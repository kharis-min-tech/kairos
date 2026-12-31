import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CHURCH_SCOPE,
  CHURCH_SCOPE_ID,
  FunctionalRole,
  type Capability,
  type Grant,
  type SystemRole,
} from '@kairos/types';
import {
  authHasCapability,
  branchIdsVisibleFor,
  directoryBranch,
  branchIdsWithCapability,
  hasCapability,
  resolveGrants,
  ANY_SCOPE,
  authHasAnyCapability,
} from './grants';

// ── hasCapability ──────────────────────────────────────────

describe('hasCapability — break-glass and shims', () => {
  it('admin bypasses every capability regardless of grants', () => {
    expect(hasCapability([], 'admin', 'branch:rbac')).toBe(true);
    expect(
      hasCapability([], 'admin', 'fellowship:write', {
        kind: 'fellowship',
        id: 'anything',
      }),
    ).toBe(true);
  });

  it('post-Phase-4c: plain member with no grants is denied even capability-tagged routes', () => {
    // The old pastor shim is gone. Pastor is now an honorific (members.honorific
    // column) and confers no capabilities of its own.
    expect(hasCapability([], 'member', 'branch:rbac')).toBe(false);
    expect(
      hasCapability([], 'member', 'fellowship:write', {
        kind: 'fellowship',
        id: 'F-X',
      }),
    ).toBe(false);
  });

  it('plain member with no grants is denied everything', () => {
    expect(hasCapability([], 'member', 'branch:read')).toBe(false);
    expect(hasCapability([], 'member', 'fellowship:write')).toBe(false);
  });
});

describe('hasCapability — exact scope match', () => {
  const fellowshipGrant: Grant = {
    role: FunctionalRole.FellowshipLeader,
    scope: { kind: 'fellowship', id: 'F-1' },
    branchId: 'B-1',
  };

  it('FellowshipLeader@F-1 can write F-1', () => {
    expect(
      hasCapability([fellowshipGrant], 'member', 'fellowship:write', {
        kind: 'fellowship',
        id: 'F-1',
      }),
    ).toBe(true);
  });

  it('FellowshipLeader@F-1 cannot write F-2', () => {
    expect(
      hasCapability([fellowshipGrant], 'member', 'fellowship:write', {
        kind: 'fellowship',
        id: 'F-2',
      }),
    ).toBe(false);
  });

  it('FellowshipLeader@F-1 cannot use a department capability', () => {
    expect(
      hasCapability([fellowshipGrant], 'member', 'department:write', {
        kind: 'department',
        id: 'D-1',
      }),
    ).toBe(false);
  });

  it('DepartmentDeputy grants the same write capability as DepartmentLeader', () => {
    const deputy: Grant = {
      role: FunctionalRole.DepartmentDeputy,
      scope: { kind: 'department', id: 'D-1' },
      branchId: 'B-1',
    };
    expect(
      hasCapability([deputy], 'member', 'department:write', {
        kind: 'department',
        id: 'D-1',
      }),
    ).toBe(true);
  });
});

describe('hasCapability — hierarchical scope', () => {
  const branchAdmin: Grant = {
    role: FunctionalRole.BranchAdmin,
    scope: { kind: 'branch', id: 'B-1' },
    branchId: 'B-1',
  };

  it('BranchAdmin@B-1 can edit a fellowship in B-1 (via branchId)', () => {
    expect(
      hasCapability([branchAdmin], 'member', 'fellowship:write', {
        kind: 'fellowship',
        id: 'F-1',
        branchId: 'B-1',
      }),
    ).toBe(false);
    // BranchAdmin does NOT carry fellowship:write — only branch:* + signup:approve.
    // The hierarchy match would apply only for branch:* capabilities.
  });

  it('BranchAdmin@B-1 satisfies branch:read for a fellowship target in B-1', () => {
    // This is the realistic hierarchy use — gates checking branch-level cap
    // with a child target.
    expect(
      hasCapability([branchAdmin], 'member', 'branch:read', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(true);
  });

  it('BranchAdmin@B-1 cannot act on B-2', () => {
    expect(
      hasCapability([branchAdmin], 'member', 'branch:rbac', {
        kind: 'branch',
        id: 'B-2',
      }),
    ).toBe(false);
  });

  it('BranchDataAdmin lacks branch:rbac', () => {
    const bda: Grant = {
      role: FunctionalRole.BranchDataAdmin,
      scope: { kind: 'branch', id: 'B-1' },
      branchId: 'B-1',
    };
    expect(
      hasCapability([bda], 'member', 'branch:rbac', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(false);
    expect(
      hasCapability([bda], 'member', 'branch:write', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(true);
  });
});

describe('hasCapability — multiple grants', () => {
  it('any matching grant suffices when no scope is supplied', () => {
    const grants: Grant[] = [
      {
        role: FunctionalRole.FellowshipLeader,
        scope: { kind: 'fellowship', id: 'F-1' },
        branchId: 'B-1',
      },
    ];
    expect(hasCapability(grants, 'member', 'fellowship:write')).toBe(true);
  });

  it('grants in different scopes do not bleed into each other', () => {
    const grants: Grant[] = [
      {
        role: FunctionalRole.FellowshipLeader,
        scope: { kind: 'fellowship', id: 'F-1' },
        branchId: 'B-1',
      },
      {
        role: FunctionalRole.DepartmentLeader,
        scope: { kind: 'department', id: 'D-2' },
        branchId: 'B-2',
      },
    ];
    expect(
      hasCapability(grants, 'member', 'fellowship:write', {
        kind: 'fellowship',
        id: 'F-1',
      }),
    ).toBe(true);
    expect(
      hasCapability(grants, 'member', 'department:write', {
        kind: 'department',
        id: 'D-2',
      }),
    ).toBe(true);
    expect(
      hasCapability(grants, 'member', 'fellowship:write', {
        kind: 'fellowship',
        id: 'F-2',
      }),
    ).toBe(false);
  });
});

describe('hasCapability — SafeguardingLead', () => {
  it('SafeguardingLead@B-1 can read safeguarding records in B-1', () => {
    const grant: Grant = {
      role: FunctionalRole.SafeguardingLead,
      scope: { kind: 'branch', id: 'B-1' },
      branchId: 'B-1',
    };
    expect(
      hasCapability([grant], 'member', 'safeguarding:read', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(true);
  });

  it('SafeguardingLead does NOT grant branch:rbac', () => {
    const grant: Grant = {
      role: FunctionalRole.SafeguardingLead,
      scope: { kind: 'branch', id: 'B-1' },
      branchId: 'B-1',
    };
    expect(
      hasCapability([grant], 'member', 'branch:rbac', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(false);
  });
});

// ── hasCapability — the church scope ───────────────────────
//
// `church` is the only scope that names no entity, and the only one with no
// hierarchy. The church CONTAINS every branch, so a branch grant must never
// satisfy a church-scoped check — that direction of reasoning is what the
// membership module would silently get wrong if it ever inverted.

describe('hasCapability — church scope', () => {
  const membershipAdmin: Grant = {
    role: FunctionalRole.MembershipAdmin,
    scope: CHURCH_SCOPE,
    branchId: 'B-1',
  };
  const branchAdmin: Grant = {
    role: FunctionalRole.BranchAdmin,
    scope: { kind: 'branch', id: 'B-1' },
    branchId: 'B-1',
  };

  it('a church grant satisfies a church-scoped check', () => {
    expect(
      hasCapability([membershipAdmin], 'member', 'membership:admin', CHURCH_SCOPE),
    ).toBe(true);
  });

  it('a branch admin does NOT satisfy a church-scoped check', () => {
    expect(hasCapability([branchAdmin], 'member', 'membership:admin', CHURCH_SCOPE)).toBe(
      false,
    );
  });

  it('a branch grant cannot reach a church target even with branchId supplied', () => {
    // Defensive: the hierarchy rule climbs from branch DOWN to fellowship and
    // department. Passing a parent branch on a church scope must not open a
    // path upward.
    expect(
      hasCapability([branchAdmin], 'member', 'membership:admin', {
        ...CHURCH_SCOPE,
        branchId: 'B-1',
      }),
    ).toBe(false);
  });

  it('a church grant does not leak into branch-scoped capabilities', () => {
    expect(
      hasCapability([membershipAdmin], 'member', 'branch:write', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(false);
  });

  it('a church grant does not cover a different capability at church scope', () => {
    expect(hasCapability([membershipAdmin], 'member', 'branch:rbac', CHURCH_SCOPE)).toBe(
      false,
    );
  });

  it('a platform admin still bypasses the church scope', () => {
    expect(hasCapability([], 'admin', 'membership:admin', CHURCH_SCOPE)).toBe(true);
  });
});

// ── resolveGrants ──────────────────────────────────────────

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'innerJoin', 'leftJoin']) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.then = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectIdx: number;
const mockDb = {
  select: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectIdx = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    // Each db.select() consumes the next result; anything past the end is
    // empty rather than a repeat of the last. resolveGrants issues two
    // queries — member_roles, then branch_leadership — and repeating would
    // feed role rows to the leadership query and mint phantom pastors.
    const r = selectResults[selectIdx] ?? [];
    selectIdx++;
    return createChain(r);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveGrants', () => {
  const memberId = 'M-1';

  it('returns an empty list when the member has no member_roles rows', async () => {
    setupSelectSequence([]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toEqual([]);
  });

  it('maps branch-scoped authority rows', async () => {
    setupSelectSequence([
      { roleName: 'Branch System Admin', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' },
      { roleName: 'Branch Data Admin', branchId: 'B-2', scopeKind: 'branch', scopeId: 'B-2' },
      { roleName: 'Safeguarding Lead', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toContainEqual({
      role: FunctionalRole.BranchAdmin,
      scope: { kind: 'branch', id: 'B-1' },
      branchId: 'B-1',
    });
    expect(grants).toContainEqual({
      role: FunctionalRole.BranchDataAdmin,
      scope: { kind: 'branch', id: 'B-2' },
      branchId: 'B-2',
    });
    expect(grants).toContainEqual({
      role: FunctionalRole.SafeguardingLead,
      scope: { kind: 'branch', id: 'B-1' },
      branchId: 'B-1',
    });
  });

  it('ignores operational/volunteer role names that are not authority bundles', async () => {
    setupSelectSequence([
      { roleName: 'Worship Lead', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' },
      { roleName: 'Media Team', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toEqual([]);
  });

  it('maps fellowship-scoped FellowshipLeader rows', async () => {
    setupSelectSequence([
      { roleName: 'Fellowship Leader', branchId: 'B-1', scopeKind: 'fellowship', scopeId: 'F-1' },
      { roleName: 'Fellowship Leader', branchId: 'B-2', scopeKind: 'fellowship', scopeId: 'F-2' },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toEqual([
      {
        role: FunctionalRole.FellowshipLeader,
        scope: { kind: 'fellowship', id: 'F-1' },
        branchId: 'B-1',
      },
      {
        role: FunctionalRole.FellowshipLeader,
        scope: { kind: 'fellowship', id: 'F-2' },
        branchId: 'B-2',
      },
    ]);
  });

  it('maps department-scoped DepartmentLead vs DepartmentDeputy by role name', async () => {
    setupSelectSequence([
      { roleName: 'Department Lead', branchId: 'B-1', scopeKind: 'department', scopeId: 'D-1' },
      { roleName: 'Department Deputy', branchId: 'B-1', scopeKind: 'department', scopeId: 'D-2' },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toContainEqual({
      role: FunctionalRole.DepartmentLeader,
      scope: { kind: 'department', id: 'D-1' },
      branchId: 'B-1',
    });
    expect(grants).toContainEqual({
      role: FunctionalRole.DepartmentDeputy,
      scope: { kind: 'department', id: 'D-2' },
      branchId: 'B-1',
    });
  });

  it('skips rows with unrecognised scope kinds defensively', async () => {
    setupSelectSequence([
      { roleName: 'Branch System Admin', branchId: 'B-1', scopeKind: 'unknown', scopeId: 'X' },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toEqual([]);
  });

  it('returns mixed-scope grants from one query', async () => {
    setupSelectSequence([
      { roleName: 'Safeguarding Lead', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' },
      { roleName: 'Fellowship Leader', branchId: 'B-1', scopeKind: 'fellowship', scopeId: 'F-1' },
      { roleName: 'Department Lead', branchId: 'B-1', scopeKind: 'department', scopeId: 'D-1' },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toHaveLength(3);
  });

  it('resolves a church-scoped Membership Admin row', async () => {
    setupSelectSequence([
      {
        roleName: 'Membership Admin',
        branchId: 'B-1',
        scopeKind: 'church',
        scopeId: CHURCH_SCOPE_ID,
      },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    // `branchId` is only a query handle on a church grant, never its reach.
    expect(grants).toEqual([
      { role: FunctionalRole.MembershipAdmin, scope: CHURCH_SCOPE, branchId: 'B-1' },
    ]);
  });

  it('normalises a church row that carries a stray scope_id', async () => {
    // Belt and braces: a church scope has no entity, so whatever sits in
    // scope_id must resolve to the one church scope rather than a grant that
    // matches nothing.
    setupSelectSequence([
      {
        roleName: 'Membership Admin',
        branchId: 'B-1',
        scopeKind: 'church',
        scopeId: 'B-1',
      },
    ]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants[0]?.scope).toEqual(CHURCH_SCOPE);
  });
});

// ── Post-Phase-4c access matrix ────────────────────────────
//
// The pastor shim is gone. Only systemRole='admin' bypasses; everyone else
// must hold an explicit grant.

describe('hasCapability — post-Phase-4c access matrix', () => {
  it('admin bypasses every capability', () => {
    expect(hasCapability([], 'admin', 'branch:read')).toBe(true);
    expect(hasCapability([], 'admin', 'branch:write')).toBe(true);
    expect(hasCapability([], 'admin', 'branch:rbac')).toBe(true);
    expect(hasCapability([], 'admin', 'safeguarding:write')).toBe(true);
  });

  it('member with no grants is denied every capability', () => {
    expect(hasCapability([], 'member', 'branch:read')).toBe(false);
    expect(hasCapability([], 'member', 'fellowship:read')).toBe(false);
    expect(hasCapability([], 'member', 'department:read')).toBe(false);
  });

});

// Silence unused-import warnings for shared types.
const _capabilityRef: Capability | undefined = undefined;
const _systemRoleRef: SystemRole | undefined = undefined;
void _capabilityRef;
void _systemRoleRef;

// ── The derived BranchPastor grant ────────────────────────
//
// Safeguarding sight follows identity, not authority. A Main Pastor and a
// Minister carry the same BranchAdmin grant, so only `branch_leadership` can
// tell them apart — resolveGrants reads it and synthesises the difference.

describe('resolveGrants — Main Pastor', () => {
  const memberId = 'M-1';

  it('synthesises a BranchPastor grant for a current Main Pastor row', async () => {
    setupSelectSequence([], [{ branchId: 'B-1' }]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants).toEqual([
      { role: 'BranchPastor', scope: { kind: 'branch', id: 'B-1' }, branchId: 'B-1' },
    ]);
  });

  it('carries safeguarding sight that a plain BranchAdmin grant does not', async () => {
    setupSelectSequence(
      [{ roleName: 'Branch System Admin', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' }],
      [{ branchId: 'B-1' }],
    );
    const pastor = await resolveGrants(mockDb, memberId);

    // Same grants minus the leadership row — this is the Minister.
    setupSelectSequence(
      [{ roleName: 'Branch System Admin', branchId: 'B-1', scopeKind: 'branch', scopeId: 'B-1' }],
      [],
    );
    const minister = await resolveGrants(mockDb, memberId);

    const scope = { kind: 'branch', id: 'B-1' } as const;
    expect(hasCapability(pastor, 'member', 'safeguarding:read', scope)).toBe(true);
    expect(hasCapability(minister, 'member', 'safeguarding:read', scope)).toBe(false);
    // Both keep welfare: that one does ride on the BranchAdmin grant.
    expect(hasCapability(pastor, 'member', 'welfare:read', scope)).toBe(true);
    expect(hasCapability(minister, 'member', 'welfare:read', scope)).toBe(true);
  });

  it('mints one grant per branch a member pastors', async () => {
    setupSelectSequence([], [{ branchId: 'B-1' }, { branchId: 'B-2' }]);
    const grants = await resolveGrants(mockDb, memberId);
    expect(grants.map((g) => g.scope.id)).toEqual(['B-1', 'B-2']);
  });
});

describe('resolveGrants — Safeguarding Head', () => {
  it('maps the church-scoped role and reaches every branch', async () => {
    setupSelectSequence(
      [
        {
          roleName: 'Safeguarding Head',
          branchId: 'B-1',
          scopeKind: 'church',
          scopeId: '00000000-0000-0000-0000-000000000000',
        },
      ],
      [],
    );
    const grants = await resolveGrants(mockDb, 'M-2');
    expect(grants).toHaveLength(1);
    expect(grants[0]!.role).toBe('SafeguardingHead');
    expect(grants[0]!.scope.kind).toBe('church');

    // Reach, in a branch that is not their home branch.
    expect(
      hasCapability(grants, 'member', 'safeguarding:read', { kind: 'branch', id: 'B-7' }),
    ).toBe(true);
    // Reach is not power: still nothing outside safeguarding.
    expect(hasCapability(grants, 'member', 'branch:write', { kind: 'branch', id: 'B-7' })).toBe(
      false,
    );
  });
});

// ── branchIdsWithCapability ────────────────────────────────

describe('branchIdsWithCapability — which branches, not whether any', () => {
  const HOME = 'branch-london-central';
  const GRANTED = 'branch-freetown';

  /** A caller whose grant is over one branch while they live in another. */
  const auth = (grants: Grant[]) =>
    ({ systemRole: 'member' as SystemRole, memberId: 'M-1', branchId: HOME, grants }) as never;

  const bdaOver = (branchId: string): Grant => ({
    role: FunctionalRole.BranchDataAdmin,
    scope: { kind: 'branch', id: branchId },
    branchId,
  });

  /**
   * The trap this helper exists to close, pinned so it cannot be forgotten.
   *
   * The unscoped question asks "do you hold this anywhere?", and code that
   * then filters by `auth.branchId` reads as though it asked "do you hold
   * this HERE?". All three of these assertions are true at once, and that is
   * the whole bug: the caller passes the gate while the branch they passed it
   * for is not the branch the query goes on to use.
   *
   * Since the scope argument became required, the first line can only be
   * written as `ANY_SCOPE`. The behaviour is identical to the old two-argument
   * call, which is the point: nothing was tightened here, the omission was
   * made impossible to write by accident.
   */
  it('is true-for-any where the scope-less check is, but names the branch', () => {
    const a = auth([bdaOver(GRANTED)]);
    // The gate the old code used: true, on a branch they have no grant for.
    expect(authHasCapability(a, 'branch:read', ANY_SCOPE)).toBe(true);
    expect(authHasCapability(a, 'branch:read', { kind: 'branch', id: HOME })).toBe(false);
    // What the query actually needed to know.
    expect(branchIdsWithCapability(a, 'branch:read')).toEqual([GRANTED]);
  });

  it('does not include the caller home branch when no grant covers it', () => {
    // Measured against the running API before the fix: a Branch Data Admin
    // granted over Freetown, home branch London Central, read London
    // Central's souls (3 of them) and could not read Freetown's.
    const reach = branchIdsWithCapability(auth([bdaOver(GRANTED)]), 'branch:read');
    expect(reach).not.toContain(HOME);
  });

  it('collects every granted branch, not just the first', () => {
    const reach = branchIdsWithCapability(
      auth([bdaOver('branch-a'), bdaOver('branch-b')]),
      'branch:read',
    );
    expect(new Set(reach as string[])).toEqual(new Set(['branch-a', 'branch-b']));
  });

  it('answers "all" for a platform admin', () => {
    expect(
      branchIdsWithCapability(
        { systemRole: 'admin', memberId: 'M-1', branchId: HOME, grants: [] } as never,
        'branch:read',
      ),
    ).toBe('all');
  });

  it('answers "all" for a church-scope grant, since the church holds every branch', () => {
    const churchGrant: Grant = {
      role: FunctionalRole.MembershipAdmin,
      scope: CHURCH_SCOPE,
      branchId: HOME,
    };
    expect(branchIdsWithCapability(auth([churchGrant]), 'membership:admin')).toBe('all');
  });

  it('answers empty for a caller holding the capability nowhere', () => {
    expect(branchIdsWithCapability(auth([]), 'branch:read')).toEqual([]);
    // Empty is "narrow to your lowest tier", never "no restriction". A caller
    // that treats `[]` as unfiltered inverts the whole check.
    expect(branchIdsWithCapability(auth([]), 'branch:read')).not.toBe('all');
  });

  it('is per-capability, not per-role', () => {
    // A grant that does not carry the capability contributes no branch, even
    // though the caller plainly holds a role somewhere.
    const fellowshipLeader: Grant = {
      role: FunctionalRole.FellowshipLeader,
      scope: { kind: 'fellowship', id: 'F-1' },
      branchId: HOME,
    };
    expect(branchIdsWithCapability(auth([fellowshipLeader]), 'branch:rbac')).toEqual([]);
  });
});

// ── ANY_SCOPE ───────────────────────────────────────────────
//
// The sentinel is not a behaviour change and these cases say so in both
// directions: it admits exactly what the old two-argument call admitted, and
// it refuses exactly what that refused. If a later edit quietly turns it into
// a bypass — an early `return true` for the sentinel, say — the second and
// third cases here go red while nothing else in the suite moves.

describe('ANY_SCOPE — the unscoped question, written down', () => {
  const HOME = 'branch-london-central';
  const GRANTED = 'branch-freetown';
  const FELLOWSHIP = 'fellowship-mercy';
  const OTHER_FELLOWSHIP = 'fellowship-grace';

  const auth = (grants: Grant[], systemRole: SystemRole = 'member') =>
    ({ systemRole, memberId: 'M-1', branchId: HOME, grants }) as never;

  const bdaOver = (branchId: string): Grant => ({
    role: FunctionalRole.BranchDataAdmin,
    scope: { kind: 'branch', id: branchId },
    branchId,
  });

  const leaderOf = (fellowshipId: string): Grant => ({
    role: FunctionalRole.FellowshipLeader,
    scope: { kind: 'fellowship', id: fellowshipId },
    branchId: HOME,
  });

  it('admits a holder of the capability over anywhere at all', () => {
    expect(authHasCapability(auth([bdaOver(GRANTED)]), 'branch:read', ANY_SCOPE)).toBe(true);
  });

  it('still refuses a caller who holds the capability nowhere', () => {
    // The load-bearing half. `ANY_SCOPE` is "any scope you hold", not "no
    // check" — a gate carrying it is still a gate.
    expect(authHasCapability(auth([]), 'branch:read', ANY_SCOPE)).toBe(false);
    expect(authHasCapability(auth([leaderOf(FELLOWSHIP)]), 'branch:rbac', ANY_SCOPE)).toBe(false);
  });

  it('is not itself a scope a grant can match', () => {
    // A grant whose scope id somehow equalled the sentinel string must not
    // become a universal grant. The sentinel is deliberately not a uuid, so
    // this is defence against a future hand-written fixture rather than
    // against anything the database can store.
    const forged: Grant = {
      role: FunctionalRole.BranchAdmin,
      scope: { kind: 'branch', id: ANY_SCOPE },
      branchId: HOME,
    };
    expect(authHasCapability(auth([forged]), 'branch:read', { kind: 'branch', id: HOME })).toBe(
      false,
    );
  });

  it('a platform admin passes it, as they pass every scope', () => {
    expect(authHasCapability(auth([], 'admin'), 'branch:read', ANY_SCOPE)).toBe(true);
  });

  describe('authHasAnyCapability', () => {
    it('ORs over the capabilities at the scope it is given', () => {
      const a = auth([leaderOf(FELLOWSHIP)]);
      expect(
        authHasAnyCapability(a, { kind: 'fellowship', id: FELLOWSHIP }, 'fellowship:read', 'department:read'),
      ).toBe(true);
    });

    it('narrows to the named entity, which the unscoped form cannot', () => {
      // This is the capability the signature change buys. Before it, the only
      // question this function could ask was the first assertion, so a guard
      // wanting the second had to call `authHasCapability` twice by hand.
      const a = auth([leaderOf(FELLOWSHIP)]);
      expect(authHasAnyCapability(a, ANY_SCOPE, 'fellowship:read', 'department:read')).toBe(true);
      expect(
        authHasAnyCapability(
          a,
          { kind: 'fellowship', id: OTHER_FELLOWSHIP },
          'fellowship:read',
          'department:read',
        ),
      ).toBe(false);
    });

    it('is false when the caller holds none of them, ANY_SCOPE included', () => {
      expect(
        authHasAnyCapability(auth([]), ANY_SCOPE, 'fellowship:read', 'department:read'),
      ).toBe(false);
    });
  });
});

// ── branchIdsVisibleFor — where you are, and where you belong ──
//
// This has been wrong in both directions. First it pooled a grant-holder's
// two branches into one unlabelled list. Then, correcting that, it bound the
// single branch the token names, which quietly relocated anybody on a visit:
// they stood in Chatham and lost Bristol, their own branch, entirely.
//
// Ruled 13/12/2026: a visit adds a branch, it never takes one away. The
// student at Kent through term time has not stopped being a Bristol member,
// and reading a directory is not authority. A grant-holder already worked
// this way, because a grant names its branch and does not travel with the
// holder, so only the ungranted member was being moved.

describe('branchIdsVisibleFor — a visit adds a branch, it never takes one away', () => {
  const HOME = 'branch-bristol';
  const VISITING = 'branch-chatham';
  const GRANTED = 'branch-freetown';

  const bdaOver = (branchId: string): Grant => ({
    role: FunctionalRole.BranchDataAdmin,
    scope: { kind: 'branch', id: branchId },
    branchId,
  });

  /** `at` is the branch the token names; `home` is the one they belong to. */
  const member = (at: string, home: string, grants: Grant[] = []) =>
    ({
      systemRole: 'member' as SystemRole,
      memberId: 'M-1',
      branchId: at,
      homeBranchId: home,
      grants,
    }) as never;

  it('gives a visiting member both the branch they are at and their own', () => {
    const visible = branchIdsVisibleFor(member(VISITING, HOME), 'branch:read');
    expect(new Set(visible as string[])).toEqual(new Set([VISITING, HOME]));
  });

  it('gives a member who is not visiting exactly one branch, not it twice', () => {
    // The two ids are the same value for the great majority of members, so
    // the common case must not come back as a duplicate: `directoryBranch`
    // and every `inArray` downstream read this list.
    expect(branchIdsVisibleFor(member(HOME, HOME), 'branch:read')).toEqual([HOME]);
  });

  it('keeps a grant-holder their home branch while they are standing elsewhere', () => {
    // Esther: Branch Data Admin over Freetown, lives in Bristol, visiting
    // Chatham. All three, and no fourth.
    const visible = branchIdsVisibleFor(
      member(VISITING, HOME, [bdaOver(GRANTED)]),
      'branch:read',
    );
    expect(new Set(visible as string[])).toEqual(new Set([GRANTED, VISITING, HOME]));
  });

  it('still says `all` for a platform admin', () => {
    const admin = {
      systemRole: 'admin' as SystemRole,
      memberId: 'M-2',
      branchId: VISITING,
      homeBranchId: HOME,
      grants: [],
    } as never;
    expect(branchIdsVisibleFor(admin, 'branch:read')).toBe('all');
  });

  it('is the set `directoryBranch` will accept, so a picker cannot over-offer', () => {
    // The contract the mobile and web branch pickers rest on: they render
    // GET /api/branches, which is this list, so every row they show is a row
    // the directory read will accept. Asserted here rather than trusted.
    const visiting = member(VISITING, HOME);
    for (const branchId of branchIdsVisibleFor(visiting, 'branch:read') as string[]) {
      expect(directoryBranch(visiting, 'branch:read', branchId)).toBe(branchId);
    }
    expect(directoryBranch(visiting, 'branch:read', GRANTED)).toBeNull();
  });
});
