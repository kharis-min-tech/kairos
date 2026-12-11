import { describe, it, expect, vi } from 'vitest';
import type { Database } from '@kairos/database';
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
   * A db double keyed by the shape of the select rather than call order, so
   * one harness serves functions that issue their queries in different
   * sequences.
   */
  function soulDb(parts: {
    soul?: Record<string, unknown>;
    souls?: Record<string, unknown>[];
    member?: Record<string, unknown>[];
    participation?: unknown[];
    followUps?: unknown[];
    total?: number;
  }) {
    const whereArgs: unknown[] = [];
    const resultFor = (fields: Record<string, unknown> | undefined): unknown => {
      const k = fields ? Object.keys(fields) : [];
      const has = (...n: string[]) => n.every((x) => k.includes(x));
      if (has('homeBranchId') && k.length <= 2) return parts.member ?? [];
      if (has('outreachId') && k.length === 1) return parts.participation ?? [];
      if (has('contactMethod')) return parts.followUps ?? [];
      if (k.length === 1 && k[0] === 'count') return [{ count: parts.total ?? 0 }];
      if (parts.souls) return parts.souls;
      return parts.soul ? [parts.soul] : [];
    };
    const double = (result: unknown): unknown =>
      new Proxy({} as Record<string | symbol, unknown>, {
        get(_t, prop) {
          if (prop === 'then') {
            return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
              Promise.resolve(result).then(res, rej);
          }
          return (...args: unknown[]) => {
            if (prop === 'where') whereArgs.push(args[0]);
            return double(result);
          };
        },
      });

    const setFn = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'soul-1' }]),
      }),
    });

    return {
      select: vi.fn((fields: Record<string, unknown>) => double(resultFor(fields))),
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
