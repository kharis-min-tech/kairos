/**
 * Which branch a member is at, as opposed to which one they belong to.
 *
 * A member can be registered at one branch and visiting another. When they
 * are, their access token names the branch they are AT, and every
 * authorisation answer the API gives is derived from that token. A client
 * that reasons from the profile's `homeBranchId` instead is asking a
 * different question, and the two disagree for exactly the people who are
 * visiting.
 *
 * That disagreement is not theoretical. It 403'd the fellowships and
 * departments directories for every visiting member, because the client asked
 * for their home branch while the server, correctly, had granted them only
 * the branch they were standing in. It also emptied the members directory for
 * the same people, silently, because `listMembers` resolves an unreachable
 * branch to a false condition rather than an error.
 *
 * So the rule lives here, in the one package the API, the web app and the
 * mobile app all depend on, rather than in three places that can drift.
 * `getActiveBranchId` in `apps/api/src/auth/service.ts` is the authority and
 * delegates to this.
 */
export function activeBranchIdOf(member: {
  homeBranchId: string;
  secondaryBranchId: string | null;
  isAtSecondaryBranch: boolean;
}): string {
  if (member.isAtSecondaryBranch && member.secondaryBranchId !== null) {
    return member.secondaryBranchId;
  }
  return member.homeBranchId;
}

/**
 * The same rule where the profile may not have loaded yet, which is the shape
 * both clients hold it in. `null` means "we do not know yet, send no branch
 * and let the server bind the token's own".
 */
export function activeBranchIdOrNull(
  member:
    | {
        homeBranchId?: string | null;
        secondaryBranchId?: string | null;
        isAtSecondaryBranch?: boolean | null;
      }
    | null
    | undefined,
): string | null {
  if (!member) return null;
  if (member.isAtSecondaryBranch && member.secondaryBranchId) {
    return member.secondaryBranchId;
  }
  return member.homeBranchId ?? null;
}
