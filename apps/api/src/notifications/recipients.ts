import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import {
  memberRoles,
  roles,
  fellowships,
  branchDepartments,
  branchLeadership,
} from '@kairos/database';

/**
 * Notification recipient resolvers — find the set of member IDs to fan an
 * event out to. Used by services that emit workflow / lifecycle events
 * affecting a branch / fellowship / department record.
 *
 * The dispatcher de-dupes recipients automatically, so callers can union
 * multiple resolver outputs without worrying about overlap.
 */

const BRANCH_AUTHORITY_ROLE_NAMES = ['Branch System Admin', 'Branch Data Admin'];

/**
 * Members holding `Branch System Admin` for a branch, WITHOUT the Data Admin.
 *
 * `resolveBranchAuthority` deliberately unions the two, because for most
 * events "who can act on this branch's records" is the right question and a
 * Data Admin can act on them. Safeguarding is the exception: a Data Admin is
 * an ops role with no pastoral standing, and `welfare:read` and
 * `safeguarding:read` were split out of `branch:write` precisely so it stops
 * reading those inboxes. A notification naming a child and telling the reader
 * to review it with the Safeguarding Lead must not go somewhere the recipient
 * cannot follow up, and must not go to someone we have already decided should
 * not see this category at all.
 */
export async function resolveBranchSystemAdmins(
  db: Database,
  branchId: string,
): Promise<string[]> {
  const rows = await db
    .select({ memberId: memberRoles.memberId })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(
        eq(memberRoles.branchId, branchId),
        eq(memberRoles.isActive, true),
        eq(roles.isActive, true),
        eq(roles.roleName, 'Branch System Admin'),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.memberId)));
}

/**
 * The branch's current Main Pastor, by identity rather than by grant.
 *
 * `branch_leadership` is the only place that knows which of a branch's
 * BranchAdmin holders is the pastor: a Minister carries the same grant and
 * nothing more, so no role-to-capability mapping can tell them apart. The same
 * table is what `resolveGrants` reads to synthesise the derived `BranchPastor`
 * grant, which is why this returns member ids rather than asking the matcher.
 *
 * A list, not one id, because a branch can be mid-handover. Empty when the
 * branch has no current Main Pastor, which is a real state and not an error:
 * the caller unions this with other resolvers.
 */
export async function resolveMainPastor(db: Database, branchId: string): Promise<string[]> {
  const rows = await db
    .select({ memberId: branchLeadership.memberId })
    .from(branchLeadership)
    .where(
      and(
        eq(branchLeadership.branchId, branchId),
        eq(branchLeadership.role, 'Main Pastor'),
        eq(branchLeadership.isCurrent, true),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.memberId)));
}

/**
 * Members holding BranchAdmin or BranchDataAdmin grants for the given branch.
 * This is the "authority lens" defined in
 * [[project-branch-authority-vs-identity]] — the people who can act on
 * branch-scoped records.
 */
export async function resolveBranchAuthority(db: Database, branchId: string): Promise<string[]> {
  const rows = await db
    .select({ memberId: memberRoles.memberId })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(
        eq(memberRoles.branchId, branchId),
        eq(memberRoles.isActive, true),
        eq(roles.isActive, true),
        inArray(roles.roleName, BRANCH_AUTHORITY_ROLE_NAMES),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.memberId)));
}

/**
 * Members listed as the leader or co-leader of a fellowship. Reads from
 * fellowships.leaderId / coLeaderId — the canonical assignment source.
 */
export async function resolveFellowshipLeaders(db: Database, fellowshipId: string): Promise<string[]> {
  const [row] = await db
    .select({ leaderId: fellowships.leaderId, coLeaderId: fellowships.coLeaderId })
    .from(fellowships)
    .where(eq(fellowships.id, fellowshipId))
    .limit(1);
  if (!row) return [];
  return [row.leaderId, row.coLeaderId].filter((x): x is string => !!x);
}

/**
 * Department lead + deputy for a branch_department row.
 */
export async function resolveDepartmentLeads(db: Database, branchDepartmentId: string): Promise<string[]> {
  const [row] = await db
    .select({
      leadMemberId: branchDepartments.leadMemberId,
      deputyMemberId: branchDepartments.deputyMemberId,
    })
    .from(branchDepartments)
    .where(eq(branchDepartments.id, branchDepartmentId))
    .limit(1);
  if (!row) return [];
  return [row.leadMemberId, row.deputyMemberId].filter((x): x is string => !!x);
}

/**
 * Members holding the SafeguardingLead role in the given branch — for
 * minor-related events that must route to SG-Leads regardless of branch
 * authority overlap.
 */
export async function resolveSafeguardingLeads(db: Database, branchId: string): Promise<string[]> {
  const rows = await db
    .select({ memberId: memberRoles.memberId })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(
        eq(memberRoles.branchId, branchId),
        eq(memberRoles.isActive, true),
        eq(roles.isActive, true),
        eq(roles.roleName, 'Safeguarding Lead'),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.memberId)));
}

/**
 * The church's Safeguarding Head. Church-scoped, so **no branch argument**.
 *
 * That missing parameter is the whole point: `SafeguardingHead` is one of the
 * three church-scoped roles, and a church grant names the charity rather than
 * a branch. Its `member_roles.branch_id` holds the grantee's home branch and
 * is only a query handle, never the grant's reach, so filtering this on a
 * branch would return the Head for their own branch and nobody for any other
 * one, which is the exact failure the RBAC sweep spent eight PRs removing.
 *
 * `scope_kind = 'church'` is asserted rather than assumed. A row for this role
 * written with a branch scope is a malformed grant, and a malformed grant must
 * not quietly become a recipient of special-category data.
 *
 * A list, and empty is a real state: not every church has appointed one.
 */
export async function resolveSafeguardingHead(db: Database): Promise<string[]> {
  const rows = await db
    .select({ memberId: memberRoles.memberId })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(
        eq(memberRoles.isActive, true),
        eq(memberRoles.scopeKind, 'church'),
        eq(roles.isActive, true),
        eq(roles.roleName, 'Safeguarding Head'),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.memberId)));
}
