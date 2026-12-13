import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignJWT, jwtVerify } from 'jose';
import { hashPassword, logger } from '@kairos/utils';
import type { AuthSecrets } from '../lib/auth-secrets';

// `isMailerLive()` reads the AWS creds off the environment, which vitest never
// binds — so without this hook every test runs down the "mailer not live"
// branch and the production behaviour (plaintext tokens withheld from the
// response) would never be exercised. Flip `mailerState.live` to assert it.
const mailerState = vi.hoisted(() => ({ live: false }));
vi.mock('@kairos/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@kairos/utils')>();
  return {
    ...actual,
    isMailerLive: () => mailerState.live,
  };
});

/**
 * `LoginResponse.tokens` became optional when MFA landed: a correct password
 * no longer always ends in a session. These tests are all about the paths
 * where it does, so they narrow loudly rather than with a non-null assertion,
 * and a test that unexpectedly gets a challenge says so instead of failing on
 * a property read.
 */
function tokensOf(result: { tokens?: { accessToken: string; refreshToken: string } }) {
  if (!result.tokens) throw new Error('expected an authenticated session, got an MFA challenge');
  return result.tokens;
}
const TEST_SECRETS: AuthSecrets = {
  accessSecret: 'dev-secret-change-me',
  refreshSecret: 'dev-refresh-secret-change-me',
  accessTokenExpiry: '15m',
  refreshTokenExpiry: '7d',
};

async function verifyAccess(token: string): Promise<Record<string, unknown>> {
  const key = new TextEncoder().encode(TEST_SECRETS.accessSecret);
  const { payload } = await jwtVerify(token, key);
  return payload as Record<string, unknown>;
}

async function signTestRefresh(memberId: string): Promise<string> {
  const key = new TextEncoder().encode(TEST_SECRETS.refreshSecret);
  return new SignJWT({ memberId })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(TEST_SECRETS.refreshTokenExpiry)
    .sign(key);
}

// Mock database
const mockSelect = vi.fn();
const mockFrom = vi.fn();
const mockWhere = vi.fn();
const mockLimit = vi.fn();
const mockInsert = vi.fn();
const mockValues = vi.fn();
const mockReturning = vi.fn();
const mockUpdate = vi.fn();
const mockSet = vi.fn();

const mockDb = {
  select: mockSelect,
  insert: mockInsert,
  update: mockUpdate,
} as unknown as import('@kairos/database').Database;

function setupSelectChain(result: unknown[]) {
  // First .select() returns the primary chain (used for the member lookup
  // in login / refreshAccessToken). Subsequent .select() calls (for the
  // branch-admin authority lookups added in 2026-06 RBAC work) get a
  // chain that resolves to an empty array — those lookups are exercised
  // in a dedicated test below.
  let firstCall = true;
  mockSelect.mockImplementation(() => {
    if (firstCall) {
      firstCall = false;
      return { from: mockFrom };
    }
    // Empty-result chain that supports .from().innerJoin().where()
    // as well as .from().where().limit() so both legacy and new
    // service calls keep typechecking through.
    const empty: Record<string, unknown> = {};
    const passthrough = () => empty;
    for (const m of ['from', 'innerJoin', 'where', 'limit', 'orderBy']) {
      empty[m] = passthrough;
    }
    empty.then = (resolve: (v: unknown) => unknown) => resolve([]);
    return empty;
  });
  mockFrom.mockReturnValue({ where: mockWhere });
  mockWhere.mockReturnValue({ limit: mockLimit });
  mockLimit.mockReturnValue(Promise.resolve(result));
}

function setupInsertChain(result: unknown[]) {
  mockInsert.mockReturnValue({ values: mockValues });
  mockValues.mockReturnValue({ returning: mockReturning });
  mockReturning.mockReturnValue(Promise.resolve(result));
}

function setupUpdateChain() {
  mockUpdate.mockReturnValue({ set: mockSet });
  mockSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
}

const baseMember = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  firstName: 'John',
  lastName: 'Doe',
  middleName: null,
  dateOfBirth: null,
  gender: 'Male',
  email: 'john@example.com',
  phone: null,
  address: null,
  city: null,
  postalCode: null,
  homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
  membershipDate: '2024-01-01',
  isActive: true,
  // Generation zero: refreshAccessToken compares this against the token's
  // `tv` claim, and a fixture without it reads as a revoked session.
  tokenVersion: 0,
  photoUrl: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  emergencyContactRelationship: null,
  passwordHash: '$2b$10$hashedpassword',
  emailVerified: true,
  mustChangePassword: false,
  approvalStatus: 'approved',
  systemRole: 'member',
  secondaryBranchId: null,
  secondaryAddress: null,
  secondaryCity: null,
  secondaryPostalCode: null,
  isAtSecondaryBranch: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  mailerState.live = false;
});

describe('signup', () => {
  it('should create a new member with hashed password', async () => {
    const { signup } = await import('./service');

    // First select: check existing email — empty
    setupSelectChain([]);

    // After the email check, phone check will re-call select
    const selectCall2 = vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
    mockSelect.mockReturnValueOnce({ from: mockFrom }); // email check
    mockFrom.mockReturnValueOnce({ where: mockWhere });
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockReturnValueOnce(Promise.resolve([])); // no existing email

    mockSelect.mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });

    void selectCall2;

    const created = { ...baseMember, isActive: false, approvalStatus: 'pending', emailVerified: false };
    setupInsertChain([created]);

    const result = await signup(mockDb, {
      firstName: 'John',
      lastName: 'Doe',
      email: 'john@example.com',
      homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
      password: 'StrongPass123!',
      acceptedPolicies: true,
      phone: '1234567890',
    });

    expect(result.member).toBeDefined();
    expect(result.member.email).toBe('john@example.com');
    // Mailer isn't bound in tests → isMailerLive() is false → the plaintext
    // token is returned as the local-dev auto-verify shortcut.
    expect(result.verificationToken).toBeDefined();
    expect(result.verificationToken?.length ?? 0).toBeGreaterThan(0);
    expect(mockInsert).toHaveBeenCalled();
  });

  it('refuses self-registration when the date of birth implies under 16', async () => {
    const { signup } = await import('./service');

    setupSelectChain([]); // email check — no existing account

    await expect(signup(mockDb, {
      firstName: 'Tim',
      lastName: 'Young',
      email: 'tim@example.com',
      homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
      password: 'StrongPass123!',
      acceptedPolicies: true,
      dateOfBirth: '2015-01-01',
    })).rejects.toThrow('under 16 cannot create their own account');

    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('persists secondary branch fields when provided', async () => {
    const { signup } = await import('./service');

    mockSelect.mockReturnValueOnce({ from: mockFrom });
    mockFrom.mockReturnValueOnce({ where: mockWhere });
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockReturnValueOnce(Promise.resolve([])); // no existing email

    const created = { ...baseMember, isActive: false, approvalStatus: 'pending', emailVerified: false, secondaryBranchId: '660e8400-e29b-41d4-a716-000000000099', secondaryAddress: '10 Side St', secondaryCity: 'Manchester', secondaryPostalCode: 'M1 1AA' };
    setupInsertChain([created]);

    const result = await signup(mockDb, {
      firstName: 'John',
      lastName: 'Doe',
      email: 'john@example.com',
      homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
      password: 'StrongPass123!',
      acceptedPolicies: true,
      secondaryBranchId: '660e8400-e29b-41d4-a716-000000000099',
      secondaryAddress: '10 Side St',
      secondaryCity: 'Manchester',
      secondaryPostalCode: 'M1 1AA',
    });

    expect(result.member).toBeDefined();
    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({
      secondaryBranchId: '660e8400-e29b-41d4-a716-000000000099',
      secondaryAddress: '10 Side St',
      secondaryCity: 'Manchester',
      secondaryPostalCode: 'M1 1AA',
    }));
  });

  it('should throw ConflictError for duplicate email', async () => {
    const { signup } = await import('./service');

    setupSelectChain([{ id: 'existing-id' }]);

    await expect(signup(mockDb, {
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'john@example.com',
      homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
      password: 'StrongPass123!',
      acceptedPolicies: true,
    })).rejects.toThrow('A member with this email already exists');
  });

  it('records terms + privacy consent inline when acceptedPolicies is true', async () => {
    const { signup } = await import('./service');

    mockSelect.mockReturnValueOnce({ from: mockFrom });
    mockFrom.mockReturnValueOnce({ where: mockWhere });
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockReturnValueOnce(Promise.resolve([]));

    const created = { ...baseMember, isActive: false, approvalStatus: 'pending', emailVerified: false };
    setupInsertChain([created]);

    await signup(mockDb, {
      firstName: 'John',
      lastName: 'Doe',
      email: 'john@example.com',
      homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
      password: 'StrongPass123!',
      acceptedPolicies: true,
    });

    const consentCall = mockValues.mock.calls.find(
      (c) => Array.isArray(c[0]) && c[0].some((r: { consentType?: string }) => r.consentType === 'terms'),
    );
    expect(consentCall).toBeTruthy();
    const rows = consentCall![0] as Array<{ consentType: string; granted: boolean }>;
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.consentType).sort()).toEqual(['privacy', 'terms']);
    expect(rows.every((r) => r.granted === true)).toBe(true);
  });

  it('skips inline consent inserts when acceptedPolicies is false (admin-invited path)', async () => {
    const { signup } = await import('./service');

    mockSelect.mockReturnValueOnce({ from: mockFrom });
    mockFrom.mockReturnValueOnce({ where: mockWhere });
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockReturnValueOnce(Promise.resolve([]));

    const created = { ...baseMember, isActive: false, approvalStatus: 'pending', emailVerified: false };
    setupInsertChain([created]);

    await signup(mockDb, {
      firstName: 'John',
      lastName: 'Doe',
      email: 'john@example.com',
      homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
      password: 'StrongPass123!',
      // acceptedPolicies omitted — service should fall through to banner-driven consent
    });

    expect(mockInsert).toHaveBeenCalledTimes(1);
  });
});

/** A second branch for the fixture to be visiting. */
const SECOND_BRANCH = '660e8400-e29b-41d4-a716-4466554400ff';

describe('login', () => {
  it('should return tokens and member profile on valid credentials', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    const member = { ...baseMember, passwordHash: hashed, lastLoginAt: null };
    setupSelectChain([member]);
    setupUpdateChain();

    const result = await login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS);

    expect(tokensOf(result).accessToken).toBeDefined();
    expect(tokensOf(result).refreshToken).toBeDefined();
    expect(result.member.email).toBe('john@example.com');
    expect(result.isFirstLogin).toBe(true);

    // Verify access token is valid JWT
    const decoded = await verifyAccess(tokensOf(result).accessToken);
    expect(decoded['memberId']).toBe(baseMember.id);
    expect(decoded['email']).toBe('john@example.com');
    expect(decoded['systemRole']).toBe('member');
  });

  it('mints both branches for a member signing in while visiting their second', async () => {
    // The token names where they ARE and where they BELONG. Collapsing the
    // second into the first would sign a visiting member in with no sight of
    // their own branch, which is the thing the field was added to stop
    // (ruled 13/12/2026). A member who is not visiting carries the same id
    // twice, so only this fixture can tell the two apart.
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    const visiting = {
      ...baseMember,
      passwordHash: hashed,
      secondaryBranchId: SECOND_BRANCH,
      isAtSecondaryBranch: true,
    };
    setupSelectChain([visiting]);
    setupUpdateChain();

    const result = await login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS);
    const decoded = await verifyAccess(tokensOf(result).accessToken);

    expect(decoded['branchId']).toBe(SECOND_BRANCH);
    expect(decoded['homeBranchId']).toBe(baseMember.homeBranchId);
  });

  it('should throw UnauthorizedError for non-existent email', async () => {
    const { login } = await import('./service');
    setupSelectChain([]);

    await expect(login(mockDb, 'nope@example.com', 'password', TEST_SECRETS))
      .rejects.toThrow('Invalid email or password');
  });

  it('should throw UnauthorizedError for wrong password', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('CorrectPass1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed }]);

    await expect(login(mockDb, 'john@example.com', 'WrongPassword', TEST_SECRETS))
      .rejects.toThrow('Invalid email or password');
  });

  it('should throw ValidationError for unverified email', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed, emailVerified: false }]);

    await expect(login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS))
      .rejects.toThrow('Email not verified');
  });

  it('should throw ValidationError for unapproved member', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed, approvalStatus: 'pending' }]);

    await expect(login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS))
      .rejects.toThrow('pending approval');
  });

  it('should reject a deactivated member (isActive false)', async () => {
    // Deactivation is how a leaver or a suspension is handled. Login checked
    // emailVerified / approvalStatus / minor but never isActive, so a
    // deactivated account kept working credentials indefinitely.
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed, isActive: false }]);
    setupUpdateChain();

    await expect(login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS))
      .rejects.toThrow('deactivated');
  });

  it('rejects a deactivated member even when every other state check passes', async () => {
    // Guards the choke point itself: issueAuthenticatedSession is shared with
    // the OAuth callback and the OAuth confirm-link exchange, neither of which
    // ran any account-state check of its own.
    const { issueAuthenticatedSession } = await import('./service');

    await expect(issueAuthenticatedSession(
      mockDb,
      { ...baseMember, isActive: false } as never,
      TEST_SECRETS,
    )).rejects.toThrow('deactivated');
  });

  it('should reject a minor (memberType child) from signing in', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed, memberType: 'child' }]);

    await expect(login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS))
      .rejects.toThrow('belongs to a minor');
  });

  it('should reject a minor (DOB under 16) from signing in', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed, dateOfBirth: '2015-01-01' }]);

    await expect(login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS))
      .rejects.toThrow('belongs to a minor');
  });

  it('mints tokens regardless of stored systemRole — login no longer narrows by role', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    setupSelectChain([{ ...baseMember, passwordHash: hashed, systemRole: 'admin', lastLoginAt: new Date() }]);
    setupUpdateChain();

    const result = await login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS);
    expect(tokensOf(result).accessToken).toBeDefined();
  });

  it('JWT branchId is secondaryBranchId when member is at secondary branch', async () => {
    const { login } = await import('./service');

    const hashed = await hashPassword('MyPassword1!');
    const secondaryBranchId = '770e8400-e29b-41d4-a716-000000000077';
    setupSelectChain([{ ...baseMember, passwordHash: hashed, secondaryBranchId, isAtSecondaryBranch: true, lastLoginAt: null }]);
    setupUpdateChain();

    const result = await login(mockDb, 'john@example.com', 'MyPassword1!', TEST_SECRETS);
    const decoded = await verifyAccess(tokensOf(result).accessToken);
    expect(decoded['branchId']).toBe(secondaryBranchId);
  });
});

describe('resolveBranchAdminAuthority', () => {
  it('returns deduplicated branch IDs from BSA role + Admin-dept membership', async () => {
    const { resolveBranchAdminAuthority } = await import('./service');

    const branchA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const branchB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const branchC = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

    // BSA query returns two rows (branchA twice → deduped), BDA returns one
    let call = 0;
    mockSelect.mockImplementation(() => {
      call += 1;
      const data = call === 1
        ? [{ branchId: branchA }, { branchId: branchA }, { branchId: branchB }]
        : [{ branchId: branchC }];
      const chain: Record<string, unknown> = {};
      const passthrough = () => chain;
      for (const m of ['from', 'innerJoin', 'where']) chain[m] = passthrough;
      chain.then = (resolve: (v: unknown) => unknown) => resolve(data);
      return chain;
    });

    const result = await resolveBranchAdminAuthority(mockDb, 'mem-1');
    expect(result.branchSystemAdminBranchIds.sort()).toEqual([branchA, branchB].sort());
    expect(result.branchDataAdminBranchIds).toEqual([branchC]);
  });
});

describe('refreshAccessToken', () => {
  it('should return new tokens for valid refresh token', async () => {
    const { refreshAccessToken } = await import('./service');

    const token = await signTestRefresh(baseMember.id);

    setupSelectChain([baseMember]);

    const result = await refreshAccessToken(mockDb, token, TEST_SECRETS);

    expect(result.accessToken).toBeDefined();
    expect(result.refreshToken).toBeDefined();
  });

  it('carries both branches through a refresh for a member who is visiting', async () => {
    // The refresh path mints a full access token from the refresh token
    // alone, so a field filled in only at login silently disappears on the
    // first refresh. That exact shape of bug has already happened here once
    // with `grants`, which is why the comment beside this one in the service
    // says to re-resolve rather than trust the old token.
    const { refreshAccessToken } = await import('./service');

    const token = await signTestRefresh(baseMember.id);
    setupSelectChain([
      { ...baseMember, secondaryBranchId: SECOND_BRANCH, isAtSecondaryBranch: true },
    ]);

    const result = await refreshAccessToken(mockDb, token, TEST_SECRETS);
    const decoded = await verifyAccess(result.accessToken);

    expect(decoded['branchId']).toBe(SECOND_BRANCH);
    expect(decoded['homeBranchId']).toBe(baseMember.homeBranchId);
  });

  it('should throw UnauthorizedError for invalid refresh token', async () => {
    const { refreshAccessToken } = await import('./service');

    await expect(refreshAccessToken(mockDb, 'invalid-token', TEST_SECRETS))
      .rejects.toThrow('Invalid or expired refresh token');
  });

  it('should throw UnauthorizedError for inactive member', async () => {
    const { refreshAccessToken } = await import('./service');

    const token = await signTestRefresh(baseMember.id);

    setupSelectChain([]);

    await expect(refreshAccessToken(mockDb, token, TEST_SECRETS))
      .rejects.toThrow('Member not found or inactive');
  });
});

describe('verifyEmail', () => {
  it('should mark email as verified when plaintext token matches stored hash', async () => {
    const { verifyEmail } = await import('./service');
    const plainToken = 'plaintext-verification-token';
    const tokenHash = await hashPassword(plainToken);

    setupSelectChain([
      {
        id: baseMember.id,
        emailVerificationToken: tokenHash,
        emailVerificationExpiry: new Date(Date.now() + 3_600_000),
      },
    ]);
    setupUpdateChain();

    await expect(verifyEmail(mockDb, plainToken)).resolves.toBeUndefined();
    expect(mockUpdate).toHaveBeenCalled();
  });

  it('should throw NotFoundError when no candidate rows exist', async () => {
    const { verifyEmail } = await import('./service');

    setupSelectChain([]);

    await expect(verifyEmail(mockDb, 'bad-token'))
      .rejects.toThrow('not found');
  });

  it('should throw NotFoundError when plaintext token does not hash-match any candidate', async () => {
    const { verifyEmail } = await import('./service');
    const rightToken = 'the-real-token';
    const wrongToken = 'guessed-token';
    const tokenHash = await hashPassword(rightToken);

    setupSelectChain([
      {
        id: baseMember.id,
        emailVerificationToken: tokenHash,
        emailVerificationExpiry: new Date(Date.now() + 3_600_000),
      },
    ]);

    await expect(verifyEmail(mockDb, wrongToken))
      .rejects.toThrow('not found');
  });
});

describe('forgotPassword', () => {
  it('should return reset token for existing email', async () => {
    const { forgotPassword } = await import('./service');

    setupSelectChain([{ id: baseMember.id, email: baseMember.email }]);

    const result = await forgotPassword(mockDb, 'john@example.com');
    // Mailer isn't live in tests, so the local-dev token is still returned.
    expect(result.resetToken).toBeDefined();
    expect(result.resetToken?.length ?? 0).toBeGreaterThan(0);
  });

  it('should return empty token for non-existent email (no enumeration)', async () => {
    const { forgotPassword } = await import('./service');

    setupSelectChain([]);

    const result = await forgotPassword(mockDb, 'nope@example.com');
    expect(result.resetToken).toBe('');
  });

  it('withholds the plaintext reset token once the mailer is live', async () => {
    // POST /api/auth/forgot-password is unauthenticated. Returning the reset
    // token in its body made any member's email address sufficient to take
    // over their account. Once the mailer is bound, email is the only path.
    mailerState.live = true;
    const { forgotPassword } = await import('./service');

    setupSelectChain([{ id: baseMember.id, email: baseMember.email, firstName: baseMember.firstName }]);
    setupUpdateChain();

    const result = await forgotPassword(mockDb, 'john@example.com');

    expect(result.resetToken).toBeUndefined();
    // The token is still minted and persisted — only the response omits it.
    expect(mockUpdate).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({
      passwordResetToken: expect.any(String),
    }));
  });
});

describe('resetPassword', () => {
  /**
   * This test used to build its own select chain with `mockSelect
   * .mockReturnValue(...)`, which made EVERY select in the call return the
   * same `{ from: { where: { limit } } }` shape. `resetPassword` dispatches a
   * `security.password_changed` notification, and `loadPreferences` ends its
   * query at `.where(...)` with no `.limit`, so it awaited a plain object and
   * threw `rows.map is not a function` inside the dispatcher.
   *
   * The dispatcher catches and logs, so the test passed. It passed for every
   * value the notification path could have had, which is the actual defect:
   * while the mock was wrong this suite could not see a dispatch regression,
   * and the failure was sitting in the passing log the whole time.
   *
   * `setupSelectChain` gives later selects a thenable, and the assertion below
   * is the one that keeps it honest.
   */
  it('should update password hash, and tell the member', async () => {
    const { resetPassword } = await import('./service');
    const dispatchFailures = vi.spyOn(logger, 'error');

    const realTokenHash = await hashPassword(baseMember.id);
    setupSelectChain([{
      id: baseMember.id,
      passwordResetToken: realTokenHash,
      passwordResetExpiry: new Date(Date.now() + 3_600_000).toISOString(),
    }]);

    setupUpdateChain();

    await expect(resetPassword(mockDb, baseMember.id, 'NewPassword123!'))
      .resolves.toBeUndefined();
    expect(mockUpdate).toHaveBeenCalled();
    expect(dispatchFailures).not.toHaveBeenCalledWith(
      'notification: dispatch failed',
      expect.anything(),
    );
    dispatchFailures.mockRestore();
  });

  it('should throw UnauthorizedError for invalid token', async () => {
    const { resetPassword } = await import('./service');

    setupSelectChain([]);

    await expect(resetPassword(mockDb, 'bad-token', 'NewPass'))
      .rejects.toThrow('Invalid or expired reset token');
  });
});

describe('getActiveBranchId', () => {
  it('returns homeBranchId when isAtSecondaryBranch is false', async () => {
    const { getActiveBranchId } = await import('./service');
    const result = getActiveBranchId({ homeBranchId: 'home-1', secondaryBranchId: 'secondary-1', isAtSecondaryBranch: false });
    expect(result).toBe('home-1');
  });

  it('returns secondaryBranchId when isAtSecondaryBranch is true', async () => {
    const { getActiveBranchId } = await import('./service');
    const result = getActiveBranchId({ homeBranchId: 'home-1', secondaryBranchId: 'secondary-1', isAtSecondaryBranch: true });
    expect(result).toBe('secondary-1');
  });

  it('returns homeBranchId when isAtSecondaryBranch is true but secondaryBranchId is null', async () => {
    const { getActiveBranchId } = await import('./service');
    const result = getActiveBranchId({ homeBranchId: 'home-1', secondaryBranchId: null, isAtSecondaryBranch: true });
    expect(result).toBe('home-1');
  });
});

describe('getMe', () => {
  it('should return member profile', async () => {
    const { getMe } = await import('./service');

    setupSelectChain([baseMember]);

    const result = await getMe(mockDb, baseMember.id);
    expect(result.email).toBe('john@example.com');
    expect(result.firstName).toBe('John');
  });

  it('should throw NotFoundError for non-existent member', async () => {
    const { getMe } = await import('./service');

    setupSelectChain([]);

    await expect(getMe(mockDb, 'non-existent-id'))
      .rejects.toThrow('not found');
  });
});

describe('completeOauthProfile', () => {
  // Chain factory local to this suite — the parent-scope helpers assume
  // a single .select() call per test, but completeOauthProfile runs
  // several (member, branch, phone conflict, consent lookups).
  function chainReturning(data: unknown) {
    const self: Record<string, unknown> = {};
    for (const m of [
      'from',
      'where',
      'limit',
      'innerJoin',
      'leftJoin',
      'orderBy',
    ]) {
      self[m] = vi.fn(() => self);
    }
    self.then = (resolve: (v: unknown) => unknown) => resolve(data);
    return self;
  }

  const ONBOARDING_MEMBER = {
    ...baseMember,
    approvalStatus: 'pending',
    isActive: false,
    passwordHash: '',
    mustCompleteProfile: true,
  };

  const AUTH_CONTEXT = {
    memberId: ONBOARDING_MEMBER.id,
    email: ONBOARDING_MEMBER.email,
    systemRole: 'member' as const,
    branchId: ONBOARDING_MEMBER.homeBranchId,
    homeBranchId: ONBOARDING_MEMBER.homeBranchId,
    activeRole: 'member' as const,
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [],
    grants: [],
  };

  it('rejects when the caller is not in onboarding state', async () => {
    const notOnboarding = { ...ONBOARDING_MEMBER, mustCompleteProfile: false };
    let call = 0;
    mockSelect.mockImplementation(() => {
      call += 1;
      if (call === 1) return chainReturning([notOnboarding]);
      return chainReturning([]);
    });

    const { completeOauthProfile } = await import('./service');
    await expect(
      completeOauthProfile(mockDb, AUTH_CONTEXT, {
        phone: '0700 000 0000',
        homeBranchId: 'branch-a',
      }),
    ).rejects.toThrow(/already completed onboarding/);
  });

  it('rejects unknown / inactive branch with a clean validation error', async () => {
    let call = 0;
    mockSelect.mockImplementation(() => {
      call += 1;
      if (call === 1) return chainReturning([ONBOARDING_MEMBER]);
      if (call === 2) return chainReturning([]); // branch lookup returns nothing
      return chainReturning([]);
    });

    const { completeOauthProfile } = await import('./service');
    await expect(
      completeOauthProfile(mockDb, AUTH_CONTEXT, {
        phone: '0700 000 0000',
        homeBranchId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toThrow(/pick an active branch/);
  });

  it('rejects when consent is required but the checkbox is unchecked', async () => {
    let call = 0;
    mockSelect.mockImplementation(() => {
      call += 1;
      if (call === 1) return chainReturning([ONBOARDING_MEMBER]);
      if (call === 2) return chainReturning([{ id: 'branch-a' }]); // branch OK
      if (call === 3) return chainReturning([]); // no phone conflict
      // consent lookups (terms + privacy) — neither exists
      return chainReturning([]);
    });

    const { completeOauthProfile } = await import('./service');
    await expect(
      completeOauthProfile(mockDb, AUTH_CONTEXT, {
        phone: '0700 000 0000',
        homeBranchId: 'branch-a',
        // acceptedPolicies omitted
      }),
    ).rejects.toThrow(/accept the Terms/);
  });

  it('happy path: writes consent + clears the flag + returns the fresh profile', async () => {
    let call = 0;
    mockSelect.mockImplementation(() => {
      call += 1;
      if (call === 1) return chainReturning([ONBOARDING_MEMBER]);
      if (call === 2) return chainReturning([{ id: 'branch-a' }]);
      if (call === 3) return chainReturning([]); // no phone conflict
      // consent lookups — neither exists
      return chainReturning([]);
    });

    // insert() for consent records (single call, awaited)
    const insertValues = vi.fn(() => Promise.resolve(undefined));
    mockInsert.mockReturnValue({ values: insertValues });

    // update() → returning(fresh member row)
    const updatedRow = {
      ...ONBOARDING_MEMBER,
      phone: '0700 000 0000',
      homeBranchId: 'branch-a',
      mustCompleteProfile: false,
    };
    const returningFn = vi.fn(() => Promise.resolve([updatedRow]));
    const whereFn = vi.fn(() => ({ returning: returningFn }));
    mockSet.mockReturnValue({ where: whereFn });
    mockUpdate.mockReturnValue({ set: mockSet });

    const { completeOauthProfile } = await import('./service');
    const result = await completeOauthProfile(mockDb, AUTH_CONTEXT, {
      phone: '0700 000 0000',
      homeBranchId: 'branch-a',
      acceptedPolicies: true,
    });

    expect(result.mustCompleteProfile).toBe(false);
    expect(result.phone).toBe('0700 000 0000');
    expect(result.homeBranchId).toBe('branch-a');

    // Consent rows were inserted (terms + privacy, one call with 2 rows)
    expect(insertValues).toHaveBeenCalledTimes(1);
    const firstCall = insertValues.mock.calls[0] as unknown as Array<Array<{ consentType: string }>>;
    const rows = firstCall[0]!;
    expect(rows.map((r) => r.consentType).sort()).toEqual(['privacy', 'terms']);

    // members.mustCompleteProfile was set to false
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: '0700 000 0000',
        homeBranchId: 'branch-a',
        mustCompleteProfile: false,
      }),
    );
  });
});
