// ── RBAC catalog ──────────────────────────────────────────
//
// Named functional role bundles + the capability strings each grants.
// Roles are scoped: BranchAdmin@<branchId>, FellowshipLeader@<fellowshipId>,
// etc. Capabilities are the verbs gates check (`branch:write`,
// `fellowship:read`...). This file is the SINGLE place to add a new
// functional role or capability; the rest of the codebase reads from here.

import type { RoleScope } from './api';
import type { SystemRole } from './enums';

export const FunctionalRole = {
  BranchAdmin: 'BranchAdmin',
  BranchDataAdmin: 'BranchDataAdmin',
  FellowshipLeader: 'FellowshipLeader',
  DepartmentLeader: 'DepartmentLeader',
  DepartmentDeputy: 'DepartmentDeputy',
  // Safeguarding for one branch, and nothing else. Branch reach over the
  // safeguarding domain only — not welfare, not the directory, not reports.
  // Always a different person from the branch's Main Pastor: the role exists
  // to be independent of branch leadership.
  SafeguardingLead: 'SafeguardingLead',
  // Safeguarding across every branch. Church-scoped because a concern raised
  // in one branch may need to escape that branch entirely — this is the
  // escalation path above the lead, and no branch grant could describe it.
  SafeguardingHead: 'SafeguardingHead',
  NewBelieversMentor: 'NewBelieversMentor',
  NewBelieversTeacher: 'NewBelieversTeacher',
  // The only church-scoped role. Runs the membership class programme end to
  // end: cohorts, sessions, the interest pool, admission, marking, graduation.
  // Deliberately NOT branch-scoped — cohorts are church-wide, so a branch
  // grant could not describe authority over one.
  MembershipAdmin: 'MembershipAdmin',
  // Per-branch liaison for the membership class programme. Ships context to
  // the local pastor and the HQ admin team; does not create cohorts or mark
  // sessions. Read-only surface over their branch's waitlist and admitted
  // members; also the recipient of the four membership lifecycle
  // notifications for members of their branch (join waitlist, admitted,
  // graduated, withdrew/lapsed).
  MembershipChampion: 'MembershipChampion',
  // Gift Aid declarations and the HMRC claim register. Church-scoped for the
  // same reason MembershipAdmin is: a declaration names the CHARITY, and one
  // charity contains every branch, so no branch grant could describe
  // authority over one. Held by finance, not by branch leadership — a
  // declaration carries a home address and a statement about the donor's tax
  // affairs, which is not branch-operations data.
  GiftAidAdmin: 'GiftAidAdmin',
  // DERIVED — never stored in `member_roles` and never assignable in the RBAC
  // admin UI. `resolveGrants` synthesises it for whoever currently holds the
  // `Main Pastor` row in `branch_leadership` for a branch.
  //
  // It exists because safeguarding sight follows identity, not authority: the
  // Main Pastor sees their branch's safeguarding queue and a Minister does
  // not, yet both carry the same `BranchAdmin` grant. No role→capability
  // mapping can tell those two apart, so the identity table has to speak.
  BranchPastor: 'BranchPastor',
} as const;
export type FunctionalRole = (typeof FunctionalRole)[keyof typeof FunctionalRole];

export const Capability = {
  BranchRead: 'branch:read',
  BranchWrite: 'branch:write',
  BranchRbac: 'branch:rbac',
  FellowshipRead: 'fellowship:read',
  FellowshipWrite: 'fellowship:write',
  DepartmentRead: 'department:read',
  DepartmentWrite: 'department:write',
  SafeguardingRead: 'safeguarding:read',
  SafeguardingWrite: 'safeguarding:write',
  // Pastoral-care concerns, split out from safeguarding so the two queues can
  // be held by different people. It used to ride on `branch:write`, which
  // meant a Branch Data Admin — a pure ops role with no pastoral standing —
  // could read both inboxes.
  WelfareRead: 'welfare:read',
  SignupApprove: 'signup:approve',
  NewBelieversMentor: 'newbelievers:mentor',
  NewBelieversTeach: 'newbelievers:teach',
  // Everything on the membership class programme is one capability. There is
  // no read/write split: the member-facing surfaces (browse cohorts, express
  // interest, see your own progress) need no capability at all, so anything
  // this gates is administration.
  MembershipAdmin: 'membership:admin',
  // Champion's read-only slice of the membership programme, scoped to a
  // branch. Grants sight of the branch's waitlist entries and members
  // currently admitted into cohorts. Never gates a mutation.
  MembershipBranchRead: 'membership:branch:read',
  // Everything administrative about Gift Aid is one capability, for the same
  // reason `membership:admin` is: the donor-facing surfaces (make a
  // declaration, see your own, withdraw it) are gated on nothing but being
  // the donor, so anything this gates is administration — reviewing
  // submissions, matching them to members, recording a withdrawal taken by
  // phone or letter, and exporting the claim register.
  GiftAidAdmin: 'giftaid:admin',
} as const;
export type Capability = (typeof Capability)[keyof typeof Capability];

/**
 * Whether a capability lets its holder see personal information about OTHER
 * people, as opposed to their own record.
 *
 * This exists to answer one question: who owes the Confidentiality & Data
 * Handling Undertaking? That is the UK GDPR Article 32(4) written authority,
 * and it binds anyone acting under the controller who has access to personal
 * data. The undertaking used to name five roles in prose and `hasPrivilegedRole`
 * used to check for the same five, so six granted roles that plainly see other
 * people's data were never asked to sign it — a Gift Aid Admin reading donors'
 * home addresses, a Safeguarding Head reading safeguarding records, and a Main
 * Pastor, who is a BranchPastor grant and held none of the five.
 *
 * Writing it as a `Record<Capability, boolean>` rather than a list is the whole
 * point. Adding a capability to the union without classifying it here does not
 * compile, so the next capability cannot repeat that quietly. Every value is
 * `true` today; the type is what keeps that honest rather than lucky.
 */
export const CapabilityRevealsOthersData: Record<Capability, boolean> = {
  'branch:read': true,
  'branch:write': true,
  'branch:rbac': true,
  'fellowship:read': true,
  'fellowship:write': true,
  'department:read': true,
  'department:write': true,
  'safeguarding:read': true,
  'safeguarding:write': true,
  'welfare:read': true,
  'signup:approve': true,
  'newbelievers:mentor': true,
  'newbelievers:teach': true,
  'membership:admin': true,
  'membership:branch:read': true,
  'giftaid:admin': true,
};

/**
 * Whether holding this role means you see other people's personal data, and so
 * must accept the confidentiality undertaking before the role is usable.
 *
 * Derived from the capability map rather than restated, so a thirteenth role
 * is covered the moment its capabilities are declared.
 */
export function roleRevealsOthersData(role: FunctionalRole): boolean {
  return RoleCapabilities[role].some((c) => CapabilityRevealsOthersData[c]);
}

export const RoleCapabilities: Record<FunctionalRole, readonly Capability[]> = {
  // Branch System Admin (DB role: "Branch System Admin") — the RBAC gatekeeper
  // for a branch. Can grant/revoke roles AND edit branch data, but does NOT
  // bypass fellowship/department scope (that's pastor-equivalent power, which
  // Phase 4 will narrow away).
  BranchAdmin: ['branch:read', 'branch:write', 'branch:rbac', 'signup:approve', 'welfare:read'],
  // Branch Data Admin — branch ops without RBAC. Promoted from "Admin
  // department lead" in the prior model.
  BranchDataAdmin: ['branch:read', 'branch:write', 'signup:approve'],
  FellowshipLeader: ['fellowship:read', 'fellowship:write'],
  DepartmentLeader: ['department:read', 'department:write'],
  DepartmentDeputy: ['department:read', 'department:write'],
  // Safeguarding only — deliberately NOT 'welfare:read'. Welfare is pastoral
  // care and belongs to the branch's leadership; safeguarding is protection
  // and belongs to someone independent of it.
  SafeguardingLead: ['safeguarding:read', 'safeguarding:write'],
  SafeguardingHead: ['safeguarding:read', 'safeguarding:write'],
  NewBelieversMentor: ['newbelievers:mentor'],
  NewBelieversTeacher: ['newbelievers:teach'],
  MembershipAdmin: ['membership:admin'],
  MembershipChampion: ['membership:branch:read'],
  GiftAidAdmin: ['giftaid:admin'],
  // Carries safeguarding sight and nothing else. Everything else a Main
  // Pastor can do already comes from their BranchAdmin grant; this bundle is
  // only what must NOT extend to a Minister holding the same grant.
  BranchPastor: ['safeguarding:read', 'safeguarding:write'],
};

// Which scope kind each role's `scope.kind` field must be. Used by
// resolveGrants to construct correctly-shaped grants and by hasCapability
// for hierarchy resolution.
export const RoleScopeKind: Record<FunctionalRole, RoleScope['kind']> = {
  BranchAdmin: 'branch',
  BranchDataAdmin: 'branch',
  FellowshipLeader: 'fellowship',
  DepartmentLeader: 'department',
  DepartmentDeputy: 'department',
  SafeguardingLead: 'branch',
  SafeguardingHead: 'church',
  NewBelieversMentor: 'branch',
  NewBelieversTeacher: 'branch',
  MembershipAdmin: 'church',
  MembershipChampion: 'branch',
  GiftAidAdmin: 'church',
  BranchPastor: 'branch',
};

// A single role assignment with its scope. For fellowship/department grants,
// `branchId` carries the parent branch so hierarchy-aware capability checks
// (a BranchAdmin@B implicitly grants on fellowships in B) don't need a
// second DB hop.
export interface Grant {
  role: FunctionalRole;
  scope: RoleScope;
  branchId: string;
}

/**
 * The capability matcher. THE one implementation.
 *
 * The API enforces with it and both clients gate UI affordances with it, so
 * that a surface a client offers is exactly a surface the server will allow.
 * It lived in three hand-copied places until the church scope arrived and
 * added a rule that all three would have had to learn separately; the copies
 * are gone. Keep it pure, and keep it here beside the catalog it reads.
 *
 * Rules:
 *   - `systemRole === 'admin'` → always true. The break-glass platform owner
 *     bypasses everything.
 *   - No `scope` argument → any grant carrying `cap` suffices.
 *   - Exact match → grant.scope.{kind,id} equals scope.{kind,id}.
 *   - Hierarchical match → a `branch` grant covers fellowship and department
 *     targets in the same branch, provided the caller passes the target's
 *     parent `branchId` on the scope object.
 *   - A `church` GRANT satisfies any target, at any depth. The church is the
 *     root and contains every branch, fellowship and department in it.
 *   - A `church` TARGET takes NO hierarchical match. The containment above
 *     runs one way only, so a branch grant must never satisfy a church-scoped
 *     check — only a church grant, or a platform admin, does.
 */
export function matchesCapability(
  grants: readonly Grant[],
  systemRole: SystemRole,
  cap: Capability,
  scope?: RoleScope & { branchId?: string },
): boolean {
  if (systemRole === 'admin') return true;

  // A church target is never reachable by climbing the branch hierarchy, so
  // it contributes no parent branch even if a caller passes one.
  const targetBranchId =
    scope?.kind === 'church'
      ? undefined
      : scope?.kind === 'branch'
        ? scope.id
        : scope?.branchId;

  for (const grant of grants) {
    const caps: readonly Capability[] = RoleCapabilities[grant.role] ?? [];
    if (!caps.includes(cap)) continue;
    if (!scope) return true;
    // A church grant reaches everything the church contains — every branch,
    // every fellowship, every department. There is one church and it is the
    // root. The converse is deliberately absent: no branch grant below ever
    // satisfies a church check, because the church is not inside a branch.
    if (grant.scope.kind === 'church') return true;
    if (grant.scope.kind === scope.kind && grant.scope.id === scope.id) return true;
    if (grant.scope.kind === 'branch' && targetBranchId && grant.scope.id === targetBranchId) {
      return true;
    }
  }
  return false;
}

// ── Who must carry a second factor ────────────────────────────────────────

/**
 * Is this caller privileged, for the purposes of mandatory MFA?
 *
 * The cyber-security checklist asks two things: that MFA can be *enforced*
 * organisation-wide, and that it is *mandatory* for privileged users. Neither
 * is expressible without a definition of "privileged", and Kairos has no such
 * flag — authority here is a set of scoped grants, not a tier. This is that
 * definition, in one place, so the API gate and both clients agree on who is
 * being asked for a code.
 *
 * **Deliberately broad: any grant at all counts.** Not "admin-ish roles", not
 * a curated subset. A `FellowshipLeader` sees the unredacted records of the
 * people in their fellowship; a `SafeguardingLead` sees children's
 * safeguarding notes; a `GiftAidAdmin` sees home addresses and statements
 * about donors' tax affairs. Every functional role in the catalog above
 * carries sight of personal data that an ordinary member does not have, so
 * drawing a line inside the set would mean arguing that some of that data
 * does not warrant a second factor. There is no version of that argument
 * worth making to an auditor.
 *
 * It follows that the population is larger than "the admins" — tens of
 * people, not two — and the enrolment support burden should be planned for
 * that number.
 *
 * **`BranchPastor` is why this takes grants rather than counting
 * `member_roles` rows.** It is DERIVED by `resolveGrants` from
 * `branch_leadership` and is never stored, so a query against `member_roles`
 * misses every Main Pastor — the people with the widest sight in a branch.
 * Always pass the resolved grants.
 */
export function isPrivileged(systemRole: SystemRole, grants: readonly Grant[]): boolean {
  if (systemRole === 'admin') return true;
  return grants.length > 0;
}
