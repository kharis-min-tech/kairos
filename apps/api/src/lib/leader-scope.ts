import { eq, and, or, inArray } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import {
  branchDepartments,
  departmentMembers,
  fellowships,
  fellowshipMembers,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { authHasCapability, authHasAnyCapability } from './grants';

/**
 * Auto-narrow reports for fellowship/department leaders without branch:read.
 * Returns the union of member IDs across all fellowships and departments the
 * caller leads/co-leads in the target branch.
 *
 *   branch:read holders (admin / pastor)  → null  (no narrowing — branch-wide)
 *   fellowship:read / department:read     → array (members of led groups)
 *   leader with no active led groups      → empty array (visible scope = nothing)
 *
 * Mirrors the souls dashboard fix: a Youth Fellowship leader's attendance
 * report should be Youth's attendance, not the whole branch's.
 */
export async function resolveLeaderScopeMemberIds(
  db: Database,
  auth: AuthContext,
  branchId: string,
): Promise<string[] | null> {
  // Scoped to the branch being reported on. Scope-less, this returned `null`
  // — meaning "no narrowing, show the whole branch" — to anyone holding
  // `branch:read` over ANY branch, including for a branch they hold nothing
  // over.
  //
  // Observable ONLY for a dual-grant caller, which is why a test written the
  // obvious way passes before and after: a single-grant Branch Data Admin
  // falls through to the next check, holds no group capability, and gets
  // `null` from there instead. The caller this changes is a department lead
  // in branch X who also holds Branch Data Admin over branch Y, asking for a
  // report on X: they used to get X branch-wide, and now get their own
  // groups within X.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) return null;
  // Plain members (no leadership cap) don't get auto-narrowed — they read
  // their branch's summary as-is. Only callers holding fellowship/department
  // read need narrowing because they'd otherwise see branch-wide data.
  //
  // NOTE, deliberately left alone: this unconditional `null` is the deeper
  // question. It hands a branch-wide report to a caller with no branch grant
  // at all, which is either correct (a branch's attendance summary is not
  // secret from the branch) or the real defect here. That is a church-process
  // call, not a code one, and narrowing it would change what every ordinary
  // member sees on /reports. Flagged, not changed.
  if (!authHasAnyCapability(auth, 'fellowship:read', 'department:read')) {
    return null;
  }

  const [ledFellowshipRows, ledDeptRows] = await Promise.all([
    db
      .select({ id: fellowships.id })
      .from(fellowships)
      .where(
        and(
          eq(fellowships.isActive, true),
          eq(fellowships.branchId, branchId),
          or(
            eq(fellowships.leaderId, auth.memberId),
            eq(fellowships.coLeaderId, auth.memberId),
          )!,
        ),
      ),
    db
      .select({ id: branchDepartments.id })
      .from(branchDepartments)
      .where(
        and(
          eq(branchDepartments.isActive, true),
          eq(branchDepartments.branchId, branchId),
          or(
            eq(branchDepartments.leadMemberId, auth.memberId),
            eq(branchDepartments.deputyMemberId, auth.memberId),
          )!,
        ),
      ),
  ]);

  const ledFellowshipIds = ledFellowshipRows.map((r) => r.id);
  const ledDeptIds = ledDeptRows.map((r) => r.id);

  if (ledFellowshipIds.length === 0 && ledDeptIds.length === 0) return [];

  const memberIdSet = new Set<string>();
  if (ledFellowshipIds.length > 0) {
    const rows = await db
      .select({ memberId: fellowshipMembers.memberId })
      .from(fellowshipMembers)
      .where(
        and(
          eq(fellowshipMembers.isActive, true),
          inArray(fellowshipMembers.fellowshipId, ledFellowshipIds),
        ),
      );
    rows.forEach((r) => memberIdSet.add(r.memberId));
  }
  if (ledDeptIds.length > 0) {
    const rows = await db
      .select({ memberId: departmentMembers.memberId })
      .from(departmentMembers)
      .where(
        and(
          eq(departmentMembers.isActive, true),
          inArray(departmentMembers.branchDepartmentId, ledDeptIds),
        ),
      );
    rows.forEach((r) => memberIdSet.add(r.memberId));
  }
  return Array.from(memberIdSet);
}

/**
 * The members of every fellowship and department this caller leads or deputises.
 *
 * Returns a Set, always — never null. That is the difference from
 * `resolveLeaderScopeMemberIds` above, which returns `null` for two unrelated
 * situations ("holds branch:read, no narrowing needed" and "holds no group
 * capability, nothing to narrow"). That overloading is fine where the caller
 * wants a report filter and reads `null` as "no WHERE clause". It is the wrong
 * shape for a permission question, where `null` would have to mean "everyone"
 * in one case and "nobody" in the other — so this asks the question directly
 * and the answer is always a set you can test membership against.
 *
 * Used by the directory to decide how much of a record a group leader sees:
 * the people in their own groups are theirs to care for, and everybody else in
 * the branch is a name and a face. See `listMembers`.
 *
 * Reads leadership from the FK columns rather than from grants, matching every
 * other leader-scoped read in the codebase. `lib/role-sync.ts` keeps the two in
 * step on every leadership mutation, and drift fails closed here: no FK row
 * means no members, which means the core projection.
 */
export async function memberIdsInGroupsLedBy(
  db: Database,
  auth: AuthContext,
): Promise<Set<string>> {
  const [ledFellowshipRows, ledDeptRows] = await Promise.all([
    db
      .select({ id: fellowships.id })
      .from(fellowships)
      .where(
        and(
          eq(fellowships.isActive, true),
          or(
            eq(fellowships.leaderId, auth.memberId),
            eq(fellowships.coLeaderId, auth.memberId),
          )!,
        ),
      ),
    db
      .select({ id: branchDepartments.id })
      .from(branchDepartments)
      .where(
        and(
          eq(branchDepartments.isActive, true),
          or(
            eq(branchDepartments.leadMemberId, auth.memberId),
            eq(branchDepartments.deputyMemberId, auth.memberId),
          )!,
        ),
      ),
  ]);

  const ledFellowshipIds = ledFellowshipRows.map((r) => r.id);
  const ledDeptIds = ledDeptRows.map((r) => r.id);
  if (ledFellowshipIds.length === 0 && ledDeptIds.length === 0) return new Set();

  const [fellowshipMemberRows, deptMemberRows] = await Promise.all([
    ledFellowshipIds.length > 0
      ? db
          .select({ memberId: fellowshipMembers.memberId })
          .from(fellowshipMembers)
          .where(
            and(
              eq(fellowshipMembers.isActive, true),
              inArray(fellowshipMembers.fellowshipId, ledFellowshipIds),
            ),
          )
      : Promise.resolve([]),
    ledDeptIds.length > 0
      ? db
          .select({ memberId: departmentMembers.memberId })
          .from(departmentMembers)
          .where(
            and(
              eq(departmentMembers.isActive, true),
              inArray(departmentMembers.branchDepartmentId, ledDeptIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const out = new Set<string>();
  for (const r of fellowshipMemberRows) out.add(r.memberId);
  for (const r of deptMemberRows) out.add(r.memberId);
  return out;
}

/**
 * Compose the leader-scope and explicit-filter member IDs:
 *   admin/pastor + no explicit filter         → null (branch-wide)
 *   admin/pastor + explicit filter            → explicit filter IDs
 *   leader      + no explicit filter          → leader-scope IDs
 *   leader      + explicit filter             → intersection
 *
 * `[]` (empty array) means "scope resolved but contains no members" — the
 * caller short-circuits to an empty report rather than running a branch-wide
 * query.
 */
export function composeScopeMemberIds(
  leaderIds: string[] | null,
  filterIds: string[] | null,
): string[] | null {
  if (leaderIds === null && filterIds === null) return null;
  if (leaderIds === null) return filterIds;
  if (filterIds === null) return leaderIds;
  const filterSet = new Set(filterIds);
  return leaderIds.filter((id) => filterSet.has(id));
}

/**
 * The altitude a home/dashboard surface renders at. Derived from capabilities
 * only — never from `systemRole`, which carries no authority (see CLAUDE.md).
 *
 *   church     → system admin: church-wide totals, no personal agenda
 *   branch     → branch admin / pastor: branch pulse + queue + agenda
 *   group      → fellowship/department leader: agenda + queue, group-scoped
 *   personal   → everyone else, including Membership Champion
 *
 * Pulse is shown from `branch` upward. `church` inverts the section order so
 * the numbers lead, because a system admin has no personal duties.
 */
export type HomeAltitude = 'church' | 'branch' | 'group' | 'personal';

export function resolveHomeAltitude(auth: AuthContext): HomeAltitude {
  if (auth.systemRole === 'admin') return 'church';
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: auth.branchId })) {
    return 'branch';
  }
  if (authHasAnyCapability(auth, 'fellowship:read', 'department:read')) return 'group';
  return 'personal';
}
