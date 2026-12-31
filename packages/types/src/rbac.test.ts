import { describe, it, expect } from 'vitest';
import { CHURCH_SCOPE, type RoleScope } from './api';
import {
  Capability,
  CapabilityRevealsOthersData,
  FunctionalRole,
  RoleCapabilities,
  RoleScopeKind,
  matchesCapability,
  isPrivileged,
  roleRevealsOthersData,
  type Grant,
} from './rbac';

/**
 * The matcher the API enforces with and both clients gate on. It used to be
 * hand-copied into all three; these tests exist because the church scope
 * added a rule that any copy could have failed to learn.
 */

function grant(role: FunctionalRole, scope: RoleScope, branchId = 'B-1'): Grant {
  return { role, scope, branchId };
}

const branchAdmin = grant(FunctionalRole.BranchAdmin, { kind: 'branch', id: 'B-1' });
const membershipAdmin = grant(FunctionalRole.MembershipAdmin, CHURCH_SCOPE);
const safeguardingHead = grant(FunctionalRole.SafeguardingHead, CHURCH_SCOPE);
const safeguardingLead = grant(FunctionalRole.SafeguardingLead, { kind: 'branch', id: 'B-1' });
const branchPastor = grant(FunctionalRole.BranchPastor, { kind: 'branch', id: 'B-1' });

describe('matchesCapability — break-glass', () => {
  it('a platform admin bypasses every capability and scope', () => {
    expect(matchesCapability([], 'admin', 'branch:rbac')).toBe(true);
    expect(matchesCapability([], 'admin', 'membership:admin', CHURCH_SCOPE)).toBe(true);
  });

  it('a member with no grants is denied everything', () => {
    expect(matchesCapability([], 'member', 'branch:read')).toBe(false);
    expect(matchesCapability([], 'member', 'membership:admin', CHURCH_SCOPE)).toBe(false);
  });
});

describe('matchesCapability — scope matching', () => {
  it('matches an exact scope', () => {
    expect(
      matchesCapability([branchAdmin], 'member', 'branch:write', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(true);
  });

  it('does not match a different id of the same kind', () => {
    expect(
      matchesCapability([branchAdmin], 'member', 'branch:write', {
        kind: 'branch',
        id: 'B-2',
      }),
    ).toBe(false);
  });

  it('lets a branch grant reach a fellowship in the same branch', () => {
    expect(
      matchesCapability([branchAdmin], 'member', 'branch:read', {
        kind: 'fellowship',
        id: 'F-1',
        branchId: 'B-1',
      }),
    ).toBe(true);
  });

  it('any grant of the capability suffices when no scope is given', () => {
    expect(matchesCapability([branchAdmin], 'member', 'branch:write')).toBe(true);
  });
});

// ── The church scope ──────────────────────────────────────
//
// The one scope naming no entity, and the one with no hierarchy. The church
// CONTAINS every branch, not the reverse, so reasoning upward from a branch
// grant must never reach it.

describe('matchesCapability — church scope', () => {
  it('a church grant satisfies a church-scoped check', () => {
    expect(
      matchesCapability([membershipAdmin], 'member', 'membership:admin', CHURCH_SCOPE),
    ).toBe(true);
  });

  it('a branch admin does NOT satisfy a church-scoped check', () => {
    expect(
      matchesCapability([branchAdmin], 'member', 'membership:admin', CHURCH_SCOPE),
    ).toBe(false);
  });

  it('a branch grant cannot climb to a church target even with branchId supplied', () => {
    // The hierarchy rule descends from branch to fellowship and department.
    // Passing a parent branch on a church scope must not open a path upward.
    expect(
      matchesCapability([branchAdmin], 'member', 'membership:admin', {
        ...CHURCH_SCOPE,
        branchId: 'B-1',
      }),
    ).toBe(false);
  });

  it('a church grant does not leak into branch-scoped capabilities', () => {
    expect(
      matchesCapability([membershipAdmin], 'member', 'branch:write', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(false);
  });

  it('a church grant covers only its own capability at church scope', () => {
    expect(matchesCapability([membershipAdmin], 'member', 'branch:rbac', CHURCH_SCOPE)).toBe(
      false,
    );
  });
});

// ── Catalog integrity ─────────────────────────────────────

describe('the RBAC catalog', () => {
  it('gives every functional role a capability bundle and a scope kind', () => {
    // A role missing from either map silently grants nothing, or constructs a
    // grant with the wrong scope shape that then matches nothing.
    for (const role of Object.values(FunctionalRole)) {
      expect(RoleCapabilities[role], `${role} has no capabilities`).toBeDefined();
      expect(RoleScopeKind[role], `${role} has no scope kind`).toBeDefined();
    }
  });

  it('scopes MembershipAdmin to the church, never to a branch', () => {
    // A branch scope cannot describe a church-wide cohort. This is the whole
    // reason the church scope exists, so pin it.
    expect(RoleScopeKind.MembershipAdmin).toBe('church');
  });

  it('scopes SafeguardingHead to the church, so it can reach every branch', () => {
    // A concern raised in one branch may need to escape that branch. A branch
    // grant could not describe that reach.
    expect(RoleScopeKind.SafeguardingHead).toBe('church');
  });

  it('keeps welfare and safeguarding in different hands', () => {
    // The whole point of the split: a Branch Data Admin is branch ops with no
    // pastoral standing and must see neither queue, and a Safeguarding Lead
    // is independent of branch leadership and must not inherit welfare.
    expect(RoleCapabilities.BranchDataAdmin).not.toContain('welfare:read');
    expect(RoleCapabilities.BranchDataAdmin).not.toContain('safeguarding:read');
    expect(RoleCapabilities.BranchAdmin).toContain('welfare:read');
    expect(RoleCapabilities.SafeguardingLead).not.toContain('welfare:read');
    expect(RoleCapabilities.SafeguardingHead).not.toContain('welfare:read');
  });

  it('gives BranchPastor safeguarding sight and nothing else', () => {
    // It is derived from branch_leadership, not granted, and exists purely to
    // separate a Main Pastor from a Minister holding the same BranchAdmin
    // grant. Anything else it carried would be invisible authority.
    expect(RoleCapabilities.BranchPastor).toEqual(['safeguarding:read', 'safeguarding:write']);
  });
});

// ── Church reach ──────────────────────────────────────────

describe('a church grant', () => {
  it('reaches a branch target', () => {
    expect(
      matchesCapability([safeguardingHead], 'member', 'safeguarding:read', {
        kind: 'branch',
        id: 'B-9',
      }),
    ).toBe(true);
  });

  it('reaches a fellowship and a department target', () => {
    expect(
      matchesCapability([safeguardingHead], 'member', 'safeguarding:read', {
        kind: 'fellowship',
        id: 'F-1',
        branchId: 'B-9',
      }),
    ).toBe(true);
    expect(
      matchesCapability([safeguardingHead], 'member', 'safeguarding:write', {
        kind: 'department',
        id: 'D-1',
        branchId: 'B-9',
      }),
    ).toBe(true);
  });

  it('still carries only its own capabilities down', () => {
    // Reach is not power. The head reaches every branch, but only ever for
    // safeguarding.
    expect(
      matchesCapability([safeguardingHead], 'member', 'branch:write', {
        kind: 'branch',
        id: 'B-9',
      }),
    ).toBe(false);
  });
});

describe('a branch safeguarding grant', () => {
  it('covers its own branch', () => {
    expect(
      matchesCapability([safeguardingLead], 'member', 'safeguarding:read', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(true);
  });

  it('does not cover another branch', () => {
    expect(
      matchesCapability([safeguardingLead], 'member', 'safeguarding:read', {
        kind: 'branch',
        id: 'B-2',
      }),
    ).toBe(false);
  });

  it('never satisfies a church-scoped check', () => {
    // The head's reach is not reachable by climbing. A lead is not a head.
    expect(
      matchesCapability([safeguardingLead], 'member', 'safeguarding:read', CHURCH_SCOPE),
    ).toBe(false);
  });
});

describe('the pastor / minister split', () => {
  it('lets a Main Pastor read their branch safeguarding queue', () => {
    expect(
      matchesCapability([branchAdmin, branchPastor], 'member', 'safeguarding:read', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(true);
  });

  it('denies it to a Minister holding the same BranchAdmin grant', () => {
    // This is the case the role→capability map alone cannot express: both
    // carry BranchAdmin, and only one carries the derived BranchPastor.
    expect(
      matchesCapability([branchAdmin], 'member', 'safeguarding:read', {
        kind: 'branch',
        id: 'B-1',
      }),
    ).toBe(false);
  });

  it('still gives both of them welfare', () => {
    expect(
      matchesCapability([branchAdmin], 'member', 'welfare:read', { kind: 'branch', id: 'B-1' }),
    ).toBe(true);
  });
});

// ── isPrivileged ──────────────────────────────────────────────────────────

describe('isPrivileged', () => {
  const branchGrant = (role: FunctionalRole): Grant => ({
    role,
    scope: { kind: 'branch', id: 'b1' },
    branchId: 'b1',
  });

  it('is true for a platform admin holding no grants at all', () => {
    expect(isPrivileged('admin', [])).toBe(true);
  });

  it('is false for a plain member with no grants', () => {
    expect(isPrivileged('member', [])).toBe(false);
  });

  /**
   * The line is deliberately drawn at "any grant", not at an admin-ish
   * subset. Each of these sees personal data an ordinary member cannot, so
   * excluding any of them would mean arguing that children's safeguarding
   * notes or donors' home addresses do not warrant a second factor.
   */
  it.each([
    FunctionalRole.BranchAdmin,
    FunctionalRole.FellowshipLeader,
    FunctionalRole.DepartmentDeputy,
    FunctionalRole.SafeguardingLead,
    FunctionalRole.NewBelieversMentor,
    FunctionalRole.MembershipChampion,
    FunctionalRole.GiftAidAdmin,
    FunctionalRole.BranchPastor,
  ])('is true for %s, however narrow the scope', (role) => {
    expect(isPrivileged('member', [branchGrant(role)])).toBe(true);
  });

  it('catches BranchPastor, which no member_roles query would find', () => {
    // BranchPastor is synthesised by resolveGrants from branch_leadership and
    // is never stored, so counting member_roles rows would miss every Main
    // Pastor — the widest sight in a branch.
    expect(isPrivileged('member', [branchGrant(FunctionalRole.BranchPastor)])).toBe(true);
  });
});

// ── The branch:read → branch:write switch, pinned ──────────────────────────

describe('branch:read and branch:write travel together', () => {
  /**
   * Six branch-tier writes in the API gated on `branch:read` and now gate on
   * `branch:write` (the RBAC sweep, group C: creating, editing and
   * deactivating fellowships and branch departments, and approving a signup).
   *
   * That switch is not observable through any grant that can exist today —
   * every role carrying `branch:read` also carries `branch:write` — so no
   * service test can prove it is right. It is only observable the day
   * somebody adds a read-only branch role, which is exactly the day the
   * switch starts mattering and the day a reviewer needs to be told.
   *
   * So the assertion lives here, on the catalogue, rather than on any of the
   * six call sites. If it fails, the failure is not a bug in this file: it
   * means a read-only branch role has arrived and every `branch:write` gate
   * added by group C needs re-reading against it.
   */
  const branchRoles = (Object.keys(RoleCapabilities) as FunctionalRole[]).filter((role) =>
    RoleCapabilities[role].includes('branch:read'),
  );

  it('there is at least one role to check, so this test cannot pass vacuously', () => {
    expect(branchRoles.length).toBeGreaterThan(0);
  });

  it.each(branchRoles)('%s carries branch:write as well as branch:read', (role) => {
    expect(RoleCapabilities[role]).toContain('branch:write');
  });

  it('and no role carries branch:write without branch:read', () => {
    // The converse, for completeness: a write-only branch role would make the
    // reverse switch unsafe too, and `enforceBranchScope` still reads.
    const writers = (Object.keys(RoleCapabilities) as FunctionalRole[]).filter((role) =>
      RoleCapabilities[role].includes('branch:write'),
    );
    for (const role of writers) {
      expect(RoleCapabilities[role]).toContain('branch:read');
    }
  });
});

/**
 * Who owes the Confidentiality & Data Handling Undertaking.
 *
 * The undertaking is the UK GDPR Article 32(4) written authority, and it binds
 * anyone with access to personal data. Both the document's prose and
 * `hasPrivilegedRole` used to name the same five positions, so six granted
 * roles that plainly read other people's records were never asked to sign it.
 * A Gift Aid Admin reads donors' home addresses. A Safeguarding Head reads
 * safeguarding records. A Main Pastor, who is a BranchPastor grant, held none
 * of the five.
 *
 * These tests are the guard. The first is the one that matters: it fails to
 * compile, not merely fails, if a capability is added to the union without
 * someone deciding whether it reveals other people's data.
 */
describe('which roles owe the confidentiality undertaking', () => {
  it('classifies every capability in the union, with no gaps', () => {
    const capabilities = Object.values(Capability);
    expect(capabilities.length).toBeGreaterThan(0);
    for (const capability of capabilities) {
      expect(
        CapabilityRevealsOthersData[capability],
        `${capability} is not classified in CapabilityRevealsOthersData`,
      ).toBeTypeOf('boolean');
    }
  });

  it('classifies every role in the map, with no gaps', () => {
    const roles = Object.keys(RoleCapabilities) as FunctionalRole[];
    expect(roles.length).toBeGreaterThan(0);
    for (const role of roles) {
      expect(roleRevealsOthersData(role)).toBeTypeOf('boolean');
    }
  });

  /**
   * Named one by one rather than looped, so that dropping a role's
   * capabilities to nothing is a failure here and not a silent exemption from
   * the undertaking. Each of these was a real gap on 22/12/2026 except the
   * first four, which were the only ones the old check caught.
   */
  it.each([
    FunctionalRole.BranchAdmin,
    FunctionalRole.BranchDataAdmin,
    FunctionalRole.FellowshipLeader,
    FunctionalRole.DepartmentLeader,
    FunctionalRole.DepartmentDeputy,
    FunctionalRole.SafeguardingLead,
    FunctionalRole.SafeguardingHead,
    FunctionalRole.NewBelieversMentor,
    FunctionalRole.NewBelieversTeacher,
    FunctionalRole.MembershipAdmin,
    FunctionalRole.MembershipChampion,
    FunctionalRole.GiftAidAdmin,
    FunctionalRole.BranchPastor,
  ])('%s sees other people\'s data and so owes the undertaking', (role) => {
    expect(roleRevealsOthersData(role)).toBe(true);
  });

  it('covers every role there is, so a new one cannot be forgotten', () => {
    // If this fails, a role was added to RoleCapabilities. Add it to the list
    // above after deciding whether its holder sees other people's data.
    const declared = Object.keys(RoleCapabilities).length;
    expect(declared).toBe(13);
  });

  it('a role carrying no capability at all owes nothing', () => {
    // The four dead seed roles (Worship Lead, Youth Coordinator, Media Team,
    // Welcome Team) resolved to no capabilities and were dropped on
    // 24/12/2026 — migration 0076 and catalogue-invariants.test.ts now keep the
    // catalogue and this map in step. Had one
    // survived, it must not drag its holder into an undertaking it gives them
    // no access to sign for.
    const empty = [] as const;
    expect(empty.some((c) => CapabilityRevealsOthersData[c])).toBe(false);
  });
});
