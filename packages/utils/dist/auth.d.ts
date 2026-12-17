import type { AuthContext } from '@kairos/types';
/**
 * Enforce that the authenticated user belongs to the specified branch.
 * Admin users bypass this check.
 */
export declare function enforceBranchAccess(auth: AuthContext, branchId: string): void;
//# sourceMappingURL=auth.d.ts.map