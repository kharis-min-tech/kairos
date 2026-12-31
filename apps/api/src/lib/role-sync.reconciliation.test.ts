/**
 * Group leadership has two sources of truth, and they must agree.
 *
 * Capability checks read grants from `member_roles`. But every leader-scoped
 * READ — `getMyLeadership`, `resolveLeaderScopeMemberIds`,
 * `memberIdsInGroupsLedBy`, `buildSoulsScopeFilter`, `listSouls` — reads
 * leadership from the FK columns instead: `fellowships.leaderId`,
 * `fellowships.coLeaderId`, `branchDepartments.leadMemberId`,
 * `branchDepartments.deputyMemberId`.
 *
 * `lib/role-sync.ts` is what keeps the two in step, reconciling `member_roles`
 * on every leadership mutation. Nothing asserted that it does, which is the
 * gap this closes (finding A6).
 *
 * ── Why it matters more since the directory change ────────────────────────
 *
 * Drift used to fail closed and quietly: an FK with no grant meant no
 * capability, so the would-be leader simply saw less. It is now also the
 * input to how much of a member's record a leader is shown. The two
 * mechanisms deciding one question is the thing worth pinning, in both
 * directions:
 *
 *   FK without grant  → leader sees their members' records but holds no
 *                       capability, so cannot act on them. Confusing, not
 *                       dangerous.
 *   grant without FK  → leader holds the capability but `memberIdsInGroupsLedBy`
 *                       returns nothing, so they get core rows for their own
 *                       people. Also fails closed.
 *
 * Neither leaks. Both are wrong. The sync helpers exist so neither happens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { syncFellowshipLeaderGrants, syncDepartmentLeadGrants } from './role-sync';

const captured: {
  updates: { set: Record<string, unknown> }[];
  inserts: Record<string, unknown>[][];
} = { updates: [], inserts: [] };

/**
 * A Drizzle double that records what the sync helpers write. The reconciler's
 * contract is "deactivate grants not in the target set, insert grants missing
 * from it", and that is a statement about the writes rather than about any
 * return value.
 */
function makeDb(opts: { roleId?: string; existingMemberIds?: string[] } = {}) {
  const roleId = opts.roleId ?? 'role-1';
  const existing = (opts.existingMemberIds ?? []).map((memberId, i) => ({
    id: `mr-${i}`,
    memberId,
  }));

  let selectCall = 0;
  const chain = (rows: unknown[]) => {
    const self: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'where', 'limit', 'innerJoin', 'leftJoin', 'orderBy']) {
      self[m] = vi.fn(() => self);
    }
    self['then'] = (resolve: (v: unknown) => unknown) => resolve(rows);
    return self;
  };

  return {
    select: vi.fn(() => {
      // 1st select resolves the role id by name; later ones read member_roles.
      const rows = selectCall++ === 0 ? [{ id: roleId }] : existing;
      return chain(rows);
    }),
    update: vi.fn(() => {
      const self: Record<string, unknown> = {};
      self['set'] = vi.fn((v: Record<string, unknown>) => {
        captured.updates.push({ set: v });
        return self;
      });
      self['where'] = vi.fn(() => Promise.resolve(undefined));
      return self;
    }),
    insert: vi.fn(() => ({
      values: vi.fn((v: Record<string, unknown>[]) => {
        captured.inserts.push(Array.isArray(v) ? v : [v]);
        return { onConflictDoNothing: vi.fn(() => Promise.resolve(undefined)) };
      }),
    })),
  } as never;
}

beforeEach(() => {
  captured.updates = [];
  captured.inserts = [];
});

describe('role-sync keeps member_roles in step with the leadership FKs', () => {
  it('grants the role when a fellowship gains a leader', async () => {
    const db = makeDb({ existingMemberIds: [] });

    await syncFellowshipLeaderGrants(db, {
      fellowshipId: 'f-1',
      branchId: 'b-1',
      leaderMemberIds: ['m-new'],
    });

    const inserted = captured.inserts.flat();
    expect(inserted.length).toBeGreaterThan(0);
    expect(inserted.some((row) => row['memberId'] === 'm-new')).toBe(true);
  });

  it('revokes the role when a fellowship loses a leader', async () => {
    // `m-old` holds an active grant and is not in the new target set.
    const db = makeDb({ existingMemberIds: ['m-old'] });

    await syncFellowshipLeaderGrants(db, {
      fellowshipId: 'f-1',
      branchId: 'b-1',
      leaderMemberIds: ['m-new'],
    });

    // Deactivation is an UPDATE setting is_active false, not a delete — the
    // row survives for the audit trail.
    expect(captured.updates.some((u) => u.set['isActive'] === false)).toBe(true);
  });

  it('deactivates every grant when a fellowship has no leader at all', async () => {
    const db = makeDb({ existingMemberIds: ['m-old'] });

    await syncFellowshipLeaderGrants(db, {
      fellowshipId: 'f-1',
      branchId: 'b-1',
      leaderMemberIds: [],
    });

    expect(captured.updates.some((u) => u.set['isActive'] === false)).toBe(true);
    expect(captured.inserts.flat()).toHaveLength(0);
  });

  it('does the same for department leads', async () => {
    const db = makeDb({ existingMemberIds: [] });

    await syncDepartmentLeadGrants(db, {
      branchDepartmentId: 'bd-1',
      branchId: 'b-1',
      leadMemberId: 'm-lead',
    });

    expect(captured.inserts.flat().some((row) => row['memberId'] === 'm-lead')).toBe(true);
  });

  /**
   * Idempotence is the property that makes the reconciler safe to call from
   * anywhere, including inside a transaction alongside the FK write itself.
   * Running it twice against a settled state must not churn rows.
   */
  it('is idempotent — re-running against the same state inserts nothing new', async () => {
    const db = makeDb({ existingMemberIds: ['m-1'] });

    await syncFellowshipLeaderGrants(db, {
      fellowshipId: 'f-1',
      branchId: 'b-1',
      leaderMemberIds: ['m-1'],
    });

    // `m-1` already holds the grant, so there is nothing to add.
    expect(captured.inserts.flat()).toHaveLength(0);
  });
});
