import { describe, it, expect, vi } from 'vitest';
import type { Database } from '@kairos/database';
import {
  branchDepartments,
  departmentMembers,
  fellowshipMembers,
  fellowships,
  followUps,
  members,
  outreachParticipants,
  souls,
} from '@kairos/database';
import { FunctionalRole } from '@kairos/types';
import { ForbiddenError } from '@kairos/utils';
import {
  TEST_IDS,
  branchGrant,
  grantedElsewhere,
  groupGrant,
  testAuth,
} from '../test-helpers';
import { reassignSoul, bulkReassignSouls, enforceSoulsExport } from './souls-service';
import { getFollowUpHistory, logFollowUp } from './follow-ups-service';
import { convertSoulToMember } from './conversion-service';

// ────────────────────────────────────────────────────────────
// Acting on a soul: the branch the grant names, not the one
// the caller stands in
// ────────────────────────────────────────────────────────────
//
// Every guard here read `effectiveRole = auth.activeRole ?? auth.systemRole`,
// which collapses to `systemRole` because nothing has minted `activeRole`
// since the role switcher was removed. `effectiveRole === 'member'` is
// therefore true for every caller who is not a platform admin, and
// `effectiveRole !== 'admin'` likewise, so these conditions did not say what
// they appeared to say, and the branch comparisons that followed used the
// caller's HOME branch rather than the one their grant named.
//
// None of these functions had a test. HOME is where the caller stands,
// GRANTED is the branch their grant names, FOREIGN is held by nobody.
describe('acting on a soul reaches the granted branch, and only that', () => {
  const HOME = TEST_IDS.branchId;
  const GRANTED = TEST_IDS.branch2Id;
  const FOREIGN = '660e8400-e29b-41d4-a716-4466554409f9';

  /**
   * A db double that dispatches on the TABLE each query reads from, resolved
   * lazily when the query is awaited rather than when `select` is called.
   *
   * Shape-dispatch was not enough once reassignment grew a group-lead path:
   * the led-fellowship query, the led-department query, the group-membership
   * check and the reachability probe all select `{ id }` and nothing else, so
   * a shape-keyed double answered every one of them with the soul row and
   * made every caller look like a fellowship lead.
   */
  function soulDb(parts: {
    soul?: Record<string, unknown>;
    souls?: Record<string, unknown>[];
    member?: Record<string, unknown>[];
    participation?: unknown[];
    followUps?: unknown[];
    total?: number;
    ledFellowships?: { id: string }[];
    ledDepartments?: { id: string }[];
    groupMembership?: { id: string }[];
    reachable?: { id: string }[];
  }) {
    const whereArgs: unknown[] = [];

    const resultFor = (state: { fields?: Record<string, unknown>; table?: unknown }): unknown => {
      const k = state.fields ? Object.keys(state.fields) : [];
      if (k.length === 1 && k[0] === 'count') return [{ count: parts.total ?? 0 }];

      switch (state.table) {
        case fellowships:
          return parts.ledFellowships ?? [];
        case branchDepartments:
          return parts.ledDepartments ?? [];
        case fellowshipMembers:
        case departmentMembers:
          return parts.groupMembership ?? [];
        case members:
          return parts.member ?? [];
        case outreachParticipants:
          return parts.participation ?? [];
        case followUps:
          return parts.followUps ?? [];
        case souls:
          // The reachability probe selects `{ id }` alone; everything else
          // reading souls wants the row or rows.
          if (k.length === 1 && k[0] === 'id') {
            if (parts.reachable) return parts.reachable;
            if (parts.souls) return parts.souls.map((row) => ({ id: row.id }));
            return parts.soul ? [{ id: parts.soul.id }] : [];
          }
          return parts.souls ?? (parts.soul ? [parts.soul] : []);
        default:
          return [];
      }
    };

    const chainFor = (fields?: Record<string, unknown>) => {
      const state: { fields?: Record<string, unknown>; table?: unknown } = { fields };
      const chain: unknown = new Proxy({} as Record<string | symbol, unknown>, {
        get(_t, prop) {
          if (prop === 'then') {
            return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
              Promise.resolve(resultFor(state)).then(res, rej);
          }
          return (...args: unknown[]) => {
            if (prop === 'from') state.table = args[0];
            if (prop === 'where') whereArgs.push(args[0]);
            return chain;
          };
        },
      });
      return chain;
    };

    const setFn = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'soul-1' }]),
      }),
    });

    return {
      select: vi.fn((fields: Record<string, unknown>) => chainFor(fields)),
      update: vi.fn().mockReturnValue({ set: setFn }),
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 'new-1' }]),
        }),
      }),
      whereArgs,
    } as never as Database & {
      whereArgs: unknown[];
      update: ReturnType<typeof vi.fn>;
      insert: ReturnType<typeof vi.fn>;
    };
  }

  const bda = (granted: string) => grantedElsewhere({ home: HOME, granted });

  describe('reassignSoul', () => {
    it('reassigns a soul in the granted branch', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: GRANTED, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: GRANTED }],
      });
      await reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, bda(GRANTED));
      expect(db.update).toHaveBeenCalled();
    });

    it('refuses a soul in the branch the caller merely stands in', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
      });
      await expect(
        reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, bda(GRANTED)),
      ).rejects.toThrow(ForbiddenError);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('refuses handing a soul to someone in a branch the caller does not administer', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: GRANTED, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: FOREIGN }],
      });
      await expect(
        reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, bda(GRANTED)),
      ).rejects.toThrow(/members from a branch you administer/);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('refuses a caller holding nothing anywhere', async () => {
      // The router used to refuse these callers before the service saw them,
      // on a role check that admitted only platform admins. With that gone
      // the service has to hold the line on its own.
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
      });
      await expect(
        reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, testAuth({ branchId: HOME })),
      ).rejects.toThrow(ForbiddenError);
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  // ── A group lead, inside their own group ────────────────
  //
  // The user's decision, 11/12/2026: a fellowship or department lead may hand
  // a soul connected to their group to one of their own members, so the lead
  // of fifty can put a name in front of someone who will actually ring it.
  // Converting a soul into an attendee record stays with branch leadership,
  // because it mints a login and skips the signup approval queue.
  //
  // The bound is the TARGET. A lead can only ever hand a soul to their own
  // people, so the power spreads follow-up around the group already carrying
  // it and cannot move a soul out of anyone's reach.
  describe('reassignSoul, as a fellowship lead', () => {
    const FELLOWSHIP = TEST_IDS.fellowshipId;
    const leadAuth = () =>
      testAuth({ branchId: HOME, grants: [groupGrant('fellowship', FELLOWSHIP, HOME)] });

    it('hands a soul in their group to one of their own members', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
        ledFellowships: [{ id: FELLOWSHIP }],
        reachable: [{ id: 'soul-1' }],
        groupMembership: [{ id: 'fm-1' }],
      });

      await reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, leadAuth());

      expect(db.update).toHaveBeenCalled();
    });

    it('refuses handing it to somebody outside their group', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
        ledFellowships: [{ id: FELLOWSHIP }],
        reachable: [{ id: 'soul-1' }],
        groupMembership: [],
      });

      await expect(
        reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, leadAuth()),
      ).rejects.toThrow(/members of your own fellowship or department/);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('refuses a soul they cannot see in the first place', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
        ledFellowships: [{ id: FELLOWSHIP }],
        reachable: [],
        groupMembership: [{ id: 'fm-1' }],
      });

      await expect(
        reassignSoul(db, 'soul-1', { assignedMemberId: TEST_IDS.pastorId }, leadAuth()),
      ).rejects.toThrow(/connected to your own group/);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('refuses a member who leads nothing, however many souls are assigned to them', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: TEST_IDS.memberId },
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
        ledFellowships: [],
        ledDepartments: [],
        reachable: [{ id: 'soul-1' }],
      });

      await expect(
        reassignSoul(
          db,
          'soul-1',
          { assignedMemberId: TEST_IDS.pastorId },
          testAuth({ branchId: HOME }),
        ),
      ).rejects.toThrow(/branch you administer/);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('still cannot convert a soul: that stays with branch leadership', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone', status: 'New' },
        ledFellowships: [{ id: FELLOWSHIP }],
      });

      await expect(convertSoulToMember(db, 'soul-1', leadAuth())).rejects.toThrow(
        /assigned to you or in a branch you administer/,
      );
      expect(db.insert).not.toHaveBeenCalled();
    });
  });

  describe('bulkReassignSouls', () => {
    it('refuses the batch when one soul sits outside the granted branches', async () => {
      const db = soulDb({
        member: [{ id: TEST_IDS.pastorId, homeBranchId: GRANTED }],
        souls: [
          { id: 's1', branchId: GRANTED, assignedMemberBranchId: GRANTED },
          { id: 's2', branchId: FOREIGN, assignedMemberBranchId: FOREIGN },
        ],
      });
      await expect(
        bulkReassignSouls(
          db,
          { soulIds: ['s1', 's2'], assignedMemberId: TEST_IDS.pastorId },
          bda(GRANTED),
        ),
      ).rejects.toThrow(/branch you administer/);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('lets a group lead hand a whole batch to one of their own members', async () => {
      // The group-lead path vouches for the whole batch, not only the souls
      // that fell outside the branch reach, because the target check bounds
      // it either way: a lead can only ever hand souls to their own people.
      const db = soulDb({
        member: [{ id: TEST_IDS.pastorId, homeBranchId: HOME }],
        souls: [
          { id: 's1', branchId: HOME, assignedMemberBranchId: HOME },
          { id: 's2', branchId: HOME, assignedMemberBranchId: HOME },
        ],
        ledFellowships: [{ id: TEST_IDS.fellowshipId }],
        reachable: [{ id: 's1' }, { id: 's2' }],
        groupMembership: [{ id: 'fm-1' }],
      });

      await bulkReassignSouls(
        db,
        { soulIds: ['s1', 's2'], assignedMemberId: TEST_IDS.pastorId },
        testAuth({
          branchId: HOME,
          grants: [groupGrant('fellowship', TEST_IDS.fellowshipId, HOME)],
        }),
      );

      expect(db.update).toHaveBeenCalled();
    });

    it('accepts a batch wholly inside the granted branches', async () => {
      const db = soulDb({
        member: [{ id: TEST_IDS.pastorId, homeBranchId: GRANTED }],
        souls: [
          { id: 's1', branchId: GRANTED, assignedMemberBranchId: GRANTED },
          { id: 's2', branchId: null, assignedMemberBranchId: GRANTED },
        ],
      });
      await bulkReassignSouls(
        db,
        { soulIds: ['s1', 's2'], assignedMemberId: TEST_IDS.pastorId },
        bda(GRANTED),
      );
      expect(db.update).toHaveBeenCalled();
    });
  });

  describe('getFollowUpHistory', () => {
    it('lets branch leadership read the history for a soul in their granted branch', async () => {
      // Previously refused: a Branch Data Admin had to be personally assigned
      // the soul, because `effectiveRole === 'member'` was true for them.
      const db = soulDb({
        soul: { id: 'soul-1', branchId: GRANTED, assignedMemberId: 'someone' },
        followUps: [],
        total: 0,
      });
      const result = await getFollowUpHistory(db, 'soul-1', bda(GRANTED), { page: 1, limit: 20 });
      expect(result.data).toEqual([]);
    });

    it('refuses an unassigned, non-participating member', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        participation: [],
      });
      await expect(
        getFollowUpHistory(db, 'soul-1', testAuth({ branchId: HOME }), { page: 1, limit: 20 }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('refuses leadership whose grant names a different branch', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone' },
        participation: [],
      });
      await expect(
        getFollowUpHistory(db, 'soul-1', bda(GRANTED), { page: 1, limit: 20 }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('still lets the assignee read it with no grant at all', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: TEST_IDS.memberId },
        followUps: [],
        total: 0,
      });
      const result = await getFollowUpHistory(db, 'soul-1', testAuth({ branchId: HOME }), {
        page: 1,
        limit: 20,
      });
      expect(result.data).toEqual([]);
    });
  });

  describe('logFollowUp', () => {
    it('stays with the assignee: branch leadership cannot log on a soul they do not hold', async () => {
      // Deliberately not widened. Being assigned the person is what confers
      // the right to follow them up, not a role, so an ops grant does not
      // make someone a recorder of pastoral contact. Reassign the soul first.
      const db = soulDb({
        soul: { id: 'soul-1', branchId: GRANTED, assignedMemberId: 'someone', status: 'New' },
      });
      await expect(
        logFollowUp(
          db,
          'soul-1',
          { contactMethod: 'Call', contactStatus: 'Reached' },
          bda(GRANTED),
        ),
      ).rejects.toThrow(/assigned to you/);
      expect(db.insert).not.toHaveBeenCalled();
    });
  });

  describe('convertSoulToMember', () => {
    it('refuses leadership whose grant names a different branch', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone', status: 'New' },
      });
      await expect(convertSoulToMember(db, 'soul-1', bda(GRANTED))).rejects.toThrow(
        /assigned to you or in a branch you administer/,
      );
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('refuses a member the soul is not assigned to', async () => {
      const db = soulDb({
        soul: { id: 'soul-1', branchId: HOME, assignedMemberId: 'someone', status: 'New' },
      });
      await expect(
        convertSoulToMember(db, 'soul-1', testAuth({ branchId: HOME })),
      ).rejects.toThrow(ForbiddenError);
      expect(db.insert).not.toHaveBeenCalled();
    });
  });

  describe('enforceSoulsExport', () => {
    it('refuses a member with no leadership of any tier', () => {
      expect(() => enforceSoulsExport(testAuth({ branchId: HOME }))).toThrow(ForbiddenError);
    });

    it('admits a branch grant, a group grant and a platform admin', () => {
      expect(() =>
        enforceSoulsExport(testAuth({ grants: [branchGrant(GRANTED, FunctionalRole.BranchAdmin)] })),
      ).not.toThrow();
      expect(() =>
        enforceSoulsExport(
          testAuth({ grants: [groupGrant('fellowship', TEST_IDS.fellowshipId, HOME)] }),
        ),
      ).not.toThrow();
      expect(() => enforceSoulsExport(testAuth({ systemRole: 'admin' }))).not.toThrow();
    });
  });
});
