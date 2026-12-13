import { describe, it, expect } from 'vitest';
import { activeBranchIdOf, activeBranchIdOrNull } from './branch-scope';

/**
 * One rule, three consumers: the API mints the token from it, and both
 * clients default their branch filter to it. They used to disagree, and the
 * disagreement 403'd every visiting member out of two directories.
 */
describe('activeBranchIdOf', () => {
  it('gives the home branch for a member who is not visiting', () => {
    expect(
      activeBranchIdOf({
        homeBranchId: 'bristol',
        secondaryBranchId: 'chatham',
        isAtSecondaryBranch: false,
      }),
    ).toBe('bristol');
  });

  it('gives the secondary branch for a member who is visiting it', () => {
    expect(
      activeBranchIdOf({
        homeBranchId: 'bristol',
        secondaryBranchId: 'chatham',
        isAtSecondaryBranch: true,
      }),
    ).toBe('chatham');
  });

  it('falls back to home when the flag is set but no secondary branch is', () => {
    // The flag outliving the branch it refers to would otherwise return null
    // into a field the token declares non-null.
    expect(
      activeBranchIdOf({
        homeBranchId: 'bristol',
        secondaryBranchId: null,
        isAtSecondaryBranch: true,
      }),
    ).toBe('bristol');
  });
});

describe('activeBranchIdOrNull', () => {
  it('is null before the profile has loaded, so the client sends no branch', () => {
    expect(activeBranchIdOrNull(null)).toBeNull();
    expect(activeBranchIdOrNull(undefined)).toBeNull();
    expect(activeBranchIdOrNull({})).toBeNull();
  });

  it('agrees with activeBranchIdOf once the profile is there', () => {
    const visiting = {
      homeBranchId: 'bristol',
      secondaryBranchId: 'chatham',
      isAtSecondaryBranch: true,
    };
    expect(activeBranchIdOrNull(visiting)).toBe(activeBranchIdOf(visiting));

    const home = { ...visiting, isAtSecondaryBranch: false };
    expect(activeBranchIdOrNull(home)).toBe(activeBranchIdOf(home));
  });
});
