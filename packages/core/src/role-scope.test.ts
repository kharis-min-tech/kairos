import { describe, it, expect } from 'vitest';
import { CHURCH_SCOPE_LABEL, roleScopeLabel } from './role-scope';

/**
 * The one place the branch-vs-church distinction is turned into words, so it
 * can be asserted once rather than per platform. Both member-detail screens
 * had their own copy and both said the same wrong thing.
 */
describe('roleScopeLabel', () => {
  it('says Church-wide for a church grant, ignoring the filing branch', () => {
    // `branchName` is populated on a church row: it is where the row sits, not
    // where the authority reaches. Rendering it is the bug this exists to stop.
    expect(roleScopeLabel({ scopeKind: 'church', branchName: 'London Central' })).toBe(
      CHURCH_SCOPE_LABEL,
    );
  });

  it('names the branch for a branch grant', () => {
    expect(roleScopeLabel({ scopeKind: 'branch', branchName: 'London Central' })).toBe(
      'London Central',
    );
  });

  it('names the parent branch for a fellowship or department grant', () => {
    // Those grants are scoped to a group inside one branch, so the branch is
    // the honest broad answer and the group name is not in this row.
    expect(roleScopeLabel({ scopeKind: 'fellowship', branchName: 'Bristol' })).toBe('Bristol');
    expect(roleScopeLabel({ scopeKind: 'department', branchName: 'Bristol' })).toBe('Bristol');
  });

  it('says nothing rather than guessing when the branch name is absent', () => {
    // A caller renders the label conditionally, so undefined means "omit the
    // line". The alternative, a placeholder, would put a shrug on the page
    // where a scope should be.
    expect(roleScopeLabel({ scopeKind: 'branch', branchName: null })).toBeUndefined();
    expect(roleScopeLabel({})).toBeUndefined();
  });

  it('still says Church-wide when the branch name is missing', () => {
    // The church label does not depend on the branch lookup succeeding.
    expect(roleScopeLabel({ scopeKind: 'church' })).toBe(CHURCH_SCOPE_LABEL);
  });

  it('does not treat an unrecognised scope kind as church', () => {
    // Fail closed on the narrow side: calling a branch grant church-wide is
    // the worse half of the pair to get wrong.
    expect(roleScopeLabel({ scopeKind: 'nonsense', branchName: 'Bristol' })).toBe('Bristol');
  });
});
