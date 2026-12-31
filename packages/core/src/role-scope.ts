/**
 * How to describe where a role applies.
 *
 * `member_roles` carries both a `branch_id` and a `(scope_kind, scope_id)`
 * pair, and they answer different questions. For a branch grant they coincide.
 * For a church grant (Safeguarding Head, Membership Admin, Gift Aid Admin)
 * `branch_id` is only the row's filing handle, "whose grants are in branch B",
 * and the reach is the whole church.
 *
 * Both member-detail screens rendered `branchName` for every role, which named
 * one branch about authority over all of them, and the revoke confirmations
 * said it too: an admin could agree to remove a role "at London Central" and
 * remove it everywhere. One helper rather than a copy per platform, because
 * the mistake was a copy per platform.
 */

/** The label for a role's scope, or `undefined` when there is nothing to say. */
export function roleScopeLabel(role: {
  scopeKind?: string | null;
  branchName?: string | null;
}): string | undefined {
  if (role.scopeKind === 'church') return CHURCH_SCOPE_LABEL;
  return role.branchName ?? undefined;
}

/**
 * How a church scope reads in the UI.
 *
 * Deliberately not "All branches": the authority is over the charity, and a
 * grant whose label enumerates branches invites the reader to imagine it could
 * name fewer of them.
 */
export const CHURCH_SCOPE_LABEL = 'Church-wide';
