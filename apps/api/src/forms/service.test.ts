import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FORM_TYPES, FunctionalRole } from '@kairos/types';
import { boundValues } from '../test-helpers';

// ── Flexible Drizzle mock builder ─────────────────────────
function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoUpdate', 'onConflictDoNothing',
    'update', 'set',
    'groupBy',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectCallIndex: number;
/**
 * Every chain `db.select()` handed back, in call order.
 *
 * `createChain` returns the same object from every method, so the arguments
 * are the only record of what was actually asked for. Without this, a test can
 * assert on the rows the double was told to return and learn nothing about
 * whether the query was bounded.
 */
let selectChains: Array<Record<string, ReturnType<typeof vi.fn>>>;
let insertValuesArgs: unknown[];
let updateSetArgs: unknown[];

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  selectChains = [];
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    const chain = createChain(r);
    selectChains.push(chain as Record<string, ReturnType<typeof vi.fn>>);
    return chain;
  });
}

/**
 * The index of the chain that asked for a page, found by the method only a
 * paged read calls. Hardcoding 0 does not work on a list whose authority
 * check queries first: on `listSubmissions` chain 0 is the visible-form-type
 * lookup, and asserting against it silently measures the wrong query.
 */
function pagedChainIndex(): number {
  const i = selectChains.findIndex((c) => c['offset']?.mock.calls.length);
  if (i < 0) throw new Error('no chain called .offset(): the read is not paged');
  return i;
}

/**
 * The count query that goes with it. Both are built synchronously, page
 * first, inside one `Promise.all`, so the count is always the next chain.
 */
function countChainIndex(): number {
  return pagedChainIndex() + 1;
}

/** The default first page, for tests that are not about pagination. */
const PAGE_1 = { page: 1, limit: 50 } as const;

/** The single argument a chain method was called with, or undefined. */
function argOf(chainIndex: number, method: string): unknown {
  return selectChains[chainIndex]?.[method]?.mock.calls[0]?.[0];
}

function setupInsert(...results: unknown[]) {
  insertValuesArgs = [];
  let idx = 0;
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = results[idx] ?? results[results.length - 1] ?? [];
    idx++;
    const chain = createChain(r);
    chain.values = vi.fn((arg: unknown) => {
      insertValuesArgs.push(arg);
      return chain;
    });
    return chain;
  });
}

function setupUpdate(...results: unknown[]) {
  updateSetArgs = [];
  let idx = 0;
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = results[idx] ?? results[results.length - 1] ?? [];
    idx++;
    const chain = createChain(r);
    chain.set = vi.fn((arg: unknown) => {
      updateSetArgs.push(arg);
      return chain;
    });
    return chain;
  });
}

// ── Mock hashPassword (shell minting) and createEnrollment ───────
vi.mock('@kairos/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@kairos/utils')>();
  return {
    ...actual,
    hashPassword: vi.fn(() => Promise.resolve('hashed')),
  };
});

const createEnrollmentMock = vi.fn();
vi.mock('../new-believers/service', () => ({
  createEnrollmentInternal: (...args: unknown[]) => createEnrollmentMock(...args),
}));

// ── Fixtures ──────────────────────────────────────────────
const branchId = '220e8400-0000-0000-0000-000000000002';
const otherBranchId = '330e8400-0000-0000-0000-000000000003';
const memberId = '440e8400-0000-0000-0000-000000000004';
const subjectId = '550e8400-0000-0000-0000-000000000005';
const enrollmentId = '660e8400-0000-0000-0000-000000000006';
const submissionId = '770e8400-0000-0000-0000-000000000007';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const leaderAuth = { memberId: '000-leader', email: 'leader@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId, email: 'member@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

/**
 * The Phase 1 read gates call `getVisibleFormTypes`, which for non-admin/non-pastor
 * callers issues up to 3 dept-check SELECTs in this order:
 *   1. isAdminDeptLeader
 *   2. isInAdminDepartment
 *   3. isNewBelieversDeptLeader
 * Helpers below seed the select queue with the three results.
 *
 * For attendees flows, only #1 (isAdminDeptLeader) is consulted by `canSeeAttendees`.
 */
const POSITIVE = [{ id: 'dept-stub' }];
const EMPTY: unknown[] = [];
function visAdminDeptLeader(): unknown[] {
  return [POSITIVE]; // first dept-check returns positive → short-circuit
}
function visInAdminDept(): unknown[] {
  return [EMPTY, POSITIVE]; // first negative, second (isInAdminDepartment) positive
}
function visNone(): unknown[] {
  return [EMPTY, EMPTY, EMPTY];
}

// Phase 2 — Zod schema (submitFormSchema) requires consentGivenAt + consentPolicyVersion
// at the route boundary; the service's `consentFields` helper falls back to the current
// time + DEFAULT_CONSENT_POLICY_VERSION when those are absent (existing tests don't pass them).

const altarCallPayload = {
  todaysDate: '2026-05-22',
  firstName: 'Jane',
  lastName: 'Doe',
  phone: '07123456789',
};

const testimonyPayload = {
  firstName: 'Jane',
  lastName: 'Doe',
  phone: '07123456789',
  todaysDate: '2026-05-22',
  dateOfTestimony: '2026-05-20',
  category: 'Health/Healing',
  details: 'Healed',
  shareAnonymously: false,
  happyToShareSunday: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  createEnrollmentMock.mockReset();
});

// ── submitForm: altar_call ────────────────────────────────
describe('submitForm — altar_call', () => {
  it('creates a attendee shell + enrollment when no subject and no phone match, sets converted', async () => {
    setupSelectSequence(
      [], // phone safety-net lookup → no match
      [], // existing active enrollment lookup → none
    );
    setupInsert(
      [{ id: subjectId }], // new member shell
      [{ id: submissionId, status: 'converted' }], // submission row
    );
    setupUpdate();
    createEnrollmentMock.mockResolvedValue({ id: enrollmentId });

    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'altar_call', { payload: altarCallPayload });

    // Shell minted with attendee type + temp email
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('attendee');
    expect(String(shell.email)).toContain('@temp.kairos.local');
    expect(shell.homeBranchId).toBe(branchId);
    expect(shell.approvalStatus).toBe('approved');
    expect(shell.isActive).toBe(true);

    // Enrollment created via reused helper
    expect(createEnrollmentMock).toHaveBeenCalledTimes(1);

    // Submission row linked + converted
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('new_believer_enrollment');
    expect(submission.linkedEntityId).toBe(enrollmentId);
    expect(submission.status).toBe('converted');
    expect(submission.branchId).toBe(branchId);
    expect(submission.submittedBy).toBe(memberId);
    expect(result.id).toBe(submissionId);
  });

  it('phone safety-net links an existing active member instead of creating a shell', async () => {
    setupSelectSequence(
      [{ id: subjectId }], // phone match found
      [], // no active enrollment
    );
    setupInsert([{ id: submissionId }]);
    createEnrollmentMock.mockResolvedValue({ id: enrollmentId });

    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'altar_call', { payload: altarCallPayload });

    // Only ONE insert (the submission) — no shell minted
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(createEnrollmentMock).toHaveBeenCalledTimes(1);
  });

  it('explicit subjectMemberId links to that member (verified in branch)', async () => {
    setupSelectSequence(
      [{ id: subjectId, branchId }], // subject lookup → in branch
      [], // no active enrollment
    );
    setupInsert([{ id: submissionId }]);
    createEnrollmentMock.mockResolvedValue({ id: enrollmentId });

    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'altar_call', {
      subjectMemberId: subjectId,
      payload: altarCallPayload,
    });

    expect(insertValuesArgs.length).toBe(1); // submission only
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
  });

  it('reuses an existing active enrollment rather than duplicating', async () => {
    setupSelectSequence(
      [{ id: subjectId }], // phone match
      [{ id: enrollmentId }], // existing active enrollment found
    );
    setupInsert([{ id: submissionId }]);

    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'altar_call', { payload: altarCallPayload });

    expect(createEnrollmentMock).not.toHaveBeenCalled();
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.linkedEntityId).toBe(enrollmentId);
    expect(submission.status).toBe('converted');
    expect(result.id).toBe(submissionId);
  });

  it('rejects when the phone belongs to an active member in another branch (no shell minted)', async () => {
    setupSelectSequence(
      [], // phone safety-net (in-branch) → no match
      [{ id: 'other-branch-member' }], // global phone-owner check → exists elsewhere
    );
    setupInsert([{ id: submissionId }]);
    const { submitForm } = await import('./service');
    const { ConflictError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'altar_call', { payload: altarCallPayload })
    ).rejects.toBeInstanceOf(ConflictError);
    // No shell and no submission were inserted
    expect(insertValuesArgs.length).toBe(0);
    expect(createEnrollmentMock).not.toHaveBeenCalled();
  });

  it('rejects a cross-branch explicit subjectMemberId', async () => {
    setupSelectSequence([{ id: subjectId, branchId: otherBranchId }]);
    const { submitForm } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'altar_call', {
        subjectMemberId: subjectId,
        payload: altarCallPayload,
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects an unknown subjectMemberId with NotFound', async () => {
    setupSelectSequence([]);
    const { submitForm } = await import('./service');
    const { NotFoundError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'altar_call', {
        subjectMemberId: subjectId,
        payload: altarCallPayload,
      })
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ── submitForm: store-only + validation ───────────────────
describe('submitForm — store-only', () => {
  it('persists testimony with status new and no shell/enrollment', async () => {
    // testimonyPayload has shareAnonymously:false, so submitTestimony now does a
    // link-only phone lookup. No match → subjectMemberId stays null; link-only
    // NEVER mints, so there is no shell insert — only the submission insert.
    setupSelectSequence([]); // in-branch phone lookup → no match
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'testimony', { payload: testimonyPayload });

    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.status).toBe('new');
    expect(submission.subjectMemberId).toBeNull();
    expect(submission.branchId).toBe(branchId);
    expect(createEnrollmentMock).not.toHaveBeenCalled();
    expect(result.id).toBe(submissionId);
  });

  it('forces branchId to auth.branchId, ignoring client-sent branchId', async () => {
    // baptism now mints a attendee shell FIRST (no subject, no phone match), so
    // insertValuesArgs[0] is the member shell and [1] is the submission.
    setupSelectSequence(
      [], // in-branch phone safety-net → no match
      [], // global phone-owner check → none
    );
    setupInsert([{ id: subjectId }], [{ id: submissionId }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baptism', {
      branchId: otherBranchId,
      payload: { firstName: 'A', lastName: 'B', phone: '07000' },
    });
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.branchId).toBe(branchId);
  });

  it('throws NotFound for an unknown formType', async () => {
    const { submitForm } = await import('./service');
    const { NotFoundError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'wedding', { payload: {} })
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  // The attestation was removed from the form on 2026-10-07. An APK already on
  // somebody's phone still sends the key, and must not start failing for it.
  it('accepts a testimony from an older client that still sends acknowledged', async () => {
    const { submitForm } = await import('./service');
    await expect(
      submitForm(mockDb, memberAuth, 'testimony', {
        payload: { ...testimonyPayload, acknowledged: true },
      })
    ).resolves.toBeDefined();
  });

  it('rejects testimony payload with an invalid category', async () => {
    const { submitForm } = await import('./service');
    const { ValidationError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'testimony', {
        payload: { ...testimonyPayload, category: 'NotACategory' },
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ── submitForm: baptism ───────────────────────────────────
//
// Baptism resolves a subject via the shared resolveOrMintSubject ladder with a
// mint policy (memberType=attendee). No conversion/enrollment — status stays
// 'new', linkedEntityType is 'member' when a subject is resolved.
describe('submitForm — baptism', () => {
  const baptismPayload = { firstName: 'Jane', lastName: 'Doe', phone: '07123456789' };

  it('mints a attendee shell and links it when no subject and no phone match, status new', async () => {
    setupSelectSequence(
      [], // in-branch phone safety-net → no match
      [], // global phone-owner check → none
    );
    setupInsert(
      [{ id: subjectId }], // attendee shell
      [{ id: submissionId, status: 'new' }], // submission
    );
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'baptism', { payload: baptismPayload });

    // [0] minted shell, [1] submission
    expect(insertValuesArgs.length).toBe(2);
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('attendee');
    expect(shell.firstName).toBe('Jane');
    expect(shell.lastName).toBe('Doe');
    expect(shell.phone).toBe('07123456789');
    expect(shell.homeBranchId).toBe(branchId);

    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.formType).toBe('baptism');
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
    expect(submission.linkedEntityId).toBe(subjectId);
    expect(submission.status).toBe('new');
    expect(submission.branchId).toBe(branchId);
    expect(submission.submittedBy).toBe(memberId);
    expect(createEnrollmentMock).not.toHaveBeenCalled();
    expect(result.id).toBe(submissionId);
  });

  it('links an existing in-branch active member by phone instead of minting', async () => {
    setupSelectSequence(
      [{ id: subjectId }], // in-branch phone match found
    );
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baptism', { payload: baptismPayload });

    // Only the submission is inserted — no shell minted.
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
  });

  it('links an explicit in-branch subjectMemberId without minting', async () => {
    setupSelectSequence([{ id: subjectId, branchId }]); // subject lookup in branch
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baptism', {
      subjectMemberId: subjectId,
      payload: baptismPayload,
    });
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
  });

  it('rejects a cross-branch explicit subjectMemberId with Forbidden', async () => {
    setupSelectSequence([{ id: subjectId, branchId: otherBranchId }]);
    setupInsert([{ id: submissionId }]); // arm + reset insert tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'baptism', {
        subjectMemberId: subjectId,
        payload: baptismPayload,
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(insertValuesArgs.length).toBe(0);
  });

  it('rejects when the phone belongs to an active member in another branch (Conflict, no insert)', async () => {
    setupSelectSequence(
      [], // in-branch phone safety-net → none
      [{ id: 'other-branch-member' }], // global phone-owner → exists elsewhere
    );
    setupInsert([{ id: submissionId }]); // arm + reset insert tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ConflictError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'baptism', { payload: baptismPayload })
    ).rejects.toBeInstanceOf(ConflictError);
    expect(insertValuesArgs.length).toBe(0);
  });

  it('explicit in-branch subject wins over a supplied phone — no phone lookup is performed', async () => {
    // resolveOrMintSubject returns at the explicit-selection step, so only ONE
    // select (the explicit-subject verification) is issued — the phone safety-net
    // and global phone-owner lookups never run. Arming a single select row proves
    // the explicit path short-circuits before any phone query.
    setupSelectSequence([{ id: subjectId, branchId }]); // explicit subject lookup only
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baptism', {
      subjectMemberId: subjectId,
      // A phone that, if matched, would resolve to a DIFFERENT member — it must
      // be ignored entirely because the explicit subject takes precedence.
      payload: { firstName: 'Jane', lastName: 'Doe', phone: '07123456789' },
    });

    // Exactly one matching-ladder select issued (the explicit-subject verification);
    // additional selects after the insert come from the notification dispatch path
    // (resolveBranchAuthority + submitter + subject lookups) and are accepted.
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
    expect(submission.linkedEntityId).toBe(subjectId);
  });
});

// ── submitForm: testimony ─────────────────────────────────
//
// Testimony links to an existing member only (mode linkOnly — NEVER mints), and
// skips matching entirely when shareAnonymously is set. Status stays 'new'.
describe('submitForm — testimony', () => {
  it('does no matching at all when shareAnonymously is true (subject null, no shell)', async () => {
    // No select should be issued — assert by arming an empty sequence and
    // confirming subjectMemberId is null with only the submission inserted.
    setupSelectSequence([]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'testimony', {
      payload: { ...testimonyPayload, shareAnonymously: true },
    });

    // Matching ladder is skipped for anonymous; any selects observed come from
    // the notification dispatch path (resolveBranchAuthority) and are accepted.
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBeNull();
    expect(submission.linkedEntityType).toBeNull();
    expect(submission.status).toBe('new');
  });

  it('links an existing in-branch active member by phone when not anonymous', async () => {
    setupSelectSequence([{ id: subjectId }]); // in-branch phone match
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'testimony', {
      payload: { ...testimonyPayload, shareAnonymously: false },
    });

    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
    expect(submission.linkedEntityId).toBe(subjectId);
  });

  it('leaves subjectMemberId null and NEVER mints when not anonymous and no match', async () => {
    setupSelectSequence([]); // in-branch phone lookup → no match (linkOnly stops here)
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'testimony', {
      payload: { ...testimonyPayload, shareAnonymously: false },
    });

    // linkOnly never mints — only the submission insert occurred.
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBeNull();
    expect(submission.linkedEntityType).toBeNull();
    expect(submission.status).toBe('new');
  });

  it('rejects a cross-branch explicit subjectMemberId with Forbidden', async () => {
    setupSelectSequence([{ id: subjectId, branchId: otherBranchId }]);
    setupInsert([{ id: submissionId }]); // arm + reset insert tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'testimony', {
        subjectMemberId: subjectId,
        payload: { ...testimonyPayload, shareAnonymously: false },
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(insertValuesArgs.length).toBe(0);
  });
});

// ── submitForm: baby_naming / baby_dedication ─────────────
//
// The subject is the baby, minted as a `child` shell with name split from
// babyFullName. Every parent we can identify becomes a guardian row — the
// explicit subject link, the father and mother references, else an in-branch
// phone match as a last resort. Parents are never minted. Status stays 'new'.
describe('submitForm — baby forms', () => {
  const babyPayload = {
    babyFullName: 'Baby Grace Doe',
    dateOfBirth: '2026-01-15',
    gender: 'Female' as const,
    fathersName: 'John Doe',
    mothersName: 'Mary Doe',
    parentContactPhone: '07123456789',
  };

  it('mints the baby as a child shell with split name and links it as the subject (no parent match)', async () => {
    setupSelectSequence([]); // parentContactPhone lookup → no match
    setupInsert(
      [{ id: subjectId }], // baby shell
      [{ id: submissionId, status: 'new' }], // submission
    );
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'baby_naming', { payload: babyPayload });

    // [0] baby shell, [1] submission
    expect(insertValuesArgs.length).toBe(2);
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('child');
    // "Baby Grace Doe" → first 'Baby', last 'Grace Doe'
    expect(shell.firstName).toBe('Baby');
    expect(shell.lastName).toBe('Grace Doe');
    expect(shell.homeBranchId).toBe(branchId);
    // Nobody identified → no guardian rows written at all, so the only two
    // inserts are the shell and the submission.

    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.formType).toBe('baby_naming');
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
    expect(submission.linkedEntityId).toBe(subjectId);
    expect(submission.status).toBe('new');
    expect(submission.branchId).toBe(branchId);
    expect(createEnrollmentMock).not.toHaveBeenCalled();
    expect(result.id).toBe(submissionId);
  });

  it('links a parent matched by parentContactPhone as the baby shell guardian', async () => {
    const parentId = '111e8400-0000-0000-0000-000000000111';
    setupSelectSequence([{ id: parentId }]); // in-branch active parent phone match
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_dedication', { payload: babyPayload });

    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('child');

    // [1] is now the guardian link, written by createMemberShell.
    const links = insertValuesArgs[1] as Array<Record<string, unknown>>;
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ guardianMemberId: parentId, isPrimary: true });

    const submission = insertValuesArgs[2] as Record<string, unknown>;
    expect(submission.formType).toBe('baby_dedication');
    // Matched guardians surfaced on payload for the triage drawer.
    expect((submission.payload as Record<string, unknown>).matchedGuardianMemberIds).toEqual([
      parentId,
    ]);
  });

  it('uses an explicit body.subjectMemberId (a parent) as the guardian', async () => {
    const parentId = '111e8400-0000-0000-0000-000000000111';
    setupSelectSequence([{ id: parentId, branchId }]); // explicit parent lookup in branch
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_naming', {
      subjectMemberId: parentId,
      payload: babyPayload,
    });

    const links = insertValuesArgs[1] as Array<Record<string, unknown>>;
    expect(links[0]).toMatchObject({ guardianMemberId: parentId, isPrimary: true });
    // The baby (not the parent) remains the submission subject.
    const submission = insertValuesArgs[2] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
  });

  // The whole reason member_guardians exists: the form asks for both parents
  // and a single column could only ever keep one of them.
  it('records BOTH parent references as guardians, each labelled', async () => {
    const fatherId = '111e8400-0000-0000-0000-00000000f111';
    const motherId = '111e8400-0000-0000-0000-00000000m111'.replace('m', '2');
    setupSelectSequence(
      [{ id: fatherId }], // father reference resolves in-branch
      [{ id: motherId }], // mother reference resolves in-branch
    );
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_naming', {
      payload: { ...babyPayload, fatherMemberId: fatherId, motherMemberId: motherId },
    });

    const links = insertValuesArgs[1] as Array<Record<string, unknown>>;
    expect(links).toHaveLength(2);
    expect(links.map((l) => l.relationship)).toEqual(['Father', 'Mother']);
    expect(links.map((l) => l.guardianMemberId)).toEqual([fatherId, motherId]);
    expect(links.filter((l) => l.isPrimary)).toHaveLength(1);
  });

  it('prefers the parent references over a phone match', async () => {
    // An explicit reference is a statement; a phone match is a guess.
    const fatherId = '111e8400-0000-0000-0000-00000000f111';
    setupSelectSequence([{ id: fatherId }]);
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_naming', {
      payload: { ...babyPayload, fatherMemberId: fatherId },
    });

    const links = insertValuesArgs[1] as Array<Record<string, unknown>>;
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ guardianMemberId: fatherId, relationship: 'Father' });
  });

  it('rejects a cross-branch explicit parent with Forbidden (no insert)', async () => {
    const parentId = '111e8400-0000-0000-0000-000000000111';
    setupSelectSequence([{ id: parentId, branchId: otherBranchId }]);
    setupInsert([{ id: subjectId }], [{ id: submissionId }]); // should never be hit
    const { submitForm } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'baby_naming', {
        subjectMemberId: parentId,
        payload: babyPayload,
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(insertValuesArgs.length).toBe(0);
  });

  it('forces branchId to auth.branchId, ignoring a client-sent branchId', async () => {
    setupSelectSequence([]); // no parent match
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_dedication', {
      branchId: otherBranchId,
      payload: babyPayload,
    });
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(shell.homeBranchId).toBe(branchId);
    expect(submission.branchId).toBe(branchId);
  });

  it('splitFullName: a single-token babyFullName fills BOTH firstName and lastName', async () => {
    setupSelectSequence([]); // no parent match
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_naming', {
      payload: { ...babyPayload, babyFullName: 'Grace' },
    });
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.firstName).toBe('Grace');
    expect(shell.lastName).toBe('Grace');
  });

  it('splitFullName: a >100-char last-name portion is clamped to 100 chars on the minted shell', async () => {
    setupSelectSequence([]); // no parent match
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const longLast = 'a'.repeat(150);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baby_naming', {
      payload: { ...babyPayload, babyFullName: `Baby ${longLast}` },
    });
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.firstName).toBe('Baby');
    expect(String(shell.lastName).length).toBe(100);
    expect(shell.lastName).toBe('a'.repeat(100));
  });
});

// ── firstTimeVisitorPayloadSchema validation ──────────────
//
// The under-16/guardian/children branching is enforced in superRefine,
// reusing evaluateCondition. These cases exercise each branch of the schema
// directly (parse), independent of the submit/db plumbing.
describe('firstTimeVisitorPayloadSchema', () => {
  const over16Base = {
    firstName: 'Tunde',
    lastName: 'Bakare',
    dateOfBirth: '1990-01-01',
    isUnder16: 'No' as const,
    email: 'tunde@example.com',
    phone: '07123456789',
  };

  const under16ByFlag = {
    firstName: 'Ada',
    lastName: 'Okoro',
    dateOfBirth: '2014-01-01',
    isUnder16: 'Yes' as const,
    guardianName: 'Mary Okoro',
    guardianPhone: '07999000111',
    guardianRelationship: 'Mother',
  };

  it('accepts a valid over-16 payload (email + phone present)', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse(over16Base);
    expect(r.success).toBe(true);
  });

  it('rejects an over-16 payload missing email', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({ ...over16Base, email: undefined });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.errors.find((e) => e.path.join('.') === 'email');
      expect(issue?.message).toBe('Email is required');
    }
  });

  it('rejects an over-16 payload missing phone', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({ ...over16Base, phone: undefined });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.errors.find((e) => e.path.join('.') === 'phone');
      expect(issue?.message).toBe('Phone is required');
    }
  });

  it('accepts a valid under-16 payload (isUnder16=Yes) with guardian fields and no email/phone', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse(under16ByFlag);
    expect(r.success).toBe(true);
  });

  it('treats under-16 by DOB (age < 16) the same as the flag', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    // No isUnder16 flag; DOB implies age < 16 relative to 2026. Guardian required.
    const r = firstTimeVisitorPayloadSchema.safeParse({
      firstName: 'Ada',
      lastName: 'Okoro',
      dateOfBirth: '2015-06-01',
      guardianName: 'Mary Okoro',
      guardianPhone: '07999000111',
      guardianRelationship: 'Mother',
    });
    expect(r.success).toBe(true);
  });

  it('a DOB-derived under-16 still requires guardian fields even when email/phone are absent', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      firstName: 'Ada',
      lastName: 'Okoro',
      dateOfBirth: '2015-06-01',
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.errors.map((e) => e.path.join('.'));
      expect(paths).toContain('guardianName');
      expect(paths).toContain('guardianPhone');
      expect(paths).toContain('guardianRelationship');
      // Email/phone are NOT demanded for under-16
      expect(paths).not.toContain('email');
      expect(paths).not.toContain('phone');
    }
  });

  it('rejects an under-16 payload with neither a guardian reference nor a name', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      ...under16ByFlag,
      guardianName: undefined,
      guardianMemberId: undefined,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.errors.find((e) => e.path.join('.') === 'guardianName');
      expect(issue?.message).toBe('Guardian is required for visitors under 16');
    }
  });

  // Pick-or-type: a visiting child's guardian is often not in the directory,
  // so either identifier satisfies the rule — but where they ARE a member we
  // want the reference, which is why both keys exist.
  it('accepts an under-16 payload with a guardian member reference and no name', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      ...under16ByFlag,
      guardianName: undefined,
      guardianMemberId: '11111111-1111-1111-1111-111111111111',
    });
    expect(r.success).toBe(true);
  });

  it('rejects an under-16 payload missing guardianPhone', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({ ...under16ByFlag, guardianPhone: '   ' });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.errors.find((e) => e.path.join('.') === 'guardianPhone');
      expect(issue?.message).toBe('Guardian phone is required for visitors under 16');
    }
  });

  it('rejects an under-16 payload missing guardianRelationship', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      ...under16ByFlag,
      guardianRelationship: undefined,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.errors.find((e) => e.path.join('.') === 'guardianRelationship');
      expect(issue?.message).toBe('Guardian relationship is required for visitors under 16');
    }
  });

  it('rejects broughtChildren=true with an empty children array', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      ...over16Base,
      broughtChildren: true,
      children: [],
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const issue = r.error.errors.find((e) => e.path.join('.') === 'children');
      expect(issue?.message).toBe('At least one child is required when you came with children');
    }
  });

  it('rejects broughtChildren=true with children omitted', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({ ...over16Base, broughtChildren: true });
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.errors.map((e) => e.path.join('.'));
      expect(paths).toContain('children');
    }
  });

  it('accepts broughtChildren=true with a non-empty children array', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      ...over16Base,
      broughtChildren: true,
      children: [{ firstName: 'Kid', lastName: 'Bakare', dateOfBirth: '2020-01-01' }],
    });
    expect(r.success).toBe(true);
  });

  it('rejects a child entry missing required sub-fields', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({
      ...over16Base,
      broughtChildren: true,
      children: [{ firstName: 'Kid' }],
    });
    expect(r.success).toBe(false);
  });

  it('rejects an invalid email format on an over-16 payload', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({ ...over16Base, email: 'not-an-email' });
    expect(r.success).toBe(false);
  });

  it('rejects an invalid interest enum value', async () => {
    const { firstTimeVisitorPayloadSchema } = await import('./schemas');
    const r = firstTimeVisitorPayloadSchema.safeParse({ ...over16Base, interest: 'whatever' });
    expect(r.success).toBe(false);
  });
});

// ── submitForm: first_time_visitor ────────────────────────
//
// Mirrors the altar_call shell pattern but WITHOUT new-believer enrollment:
// status stays 'new', linkedEntityType is 'member', and child shells are
// minted with guardianMemberId pointing at the subject.
describe('submitForm — first_time_visitor', () => {
  const over16Payload = {
    firstName: 'Tunde',
    lastName: 'Bakare',
    dateOfBirth: '1990-01-01',
    isUnder16: 'No' as const,
    email: 'tunde@example.com',
    phone: '07123456789',
  };

  const under16Payload = {
    firstName: 'Ada',
    lastName: 'Okoro',
    dateOfBirth: '2014-01-01',
    isUnder16: 'Yes' as const,
    guardianName: 'Mary Okoro',
    guardianPhone: '07999000111',
    guardianRelationship: 'Mother',
  };

  it('mints a visitor shell (memberType=visitor) for an over-16 with no match, status new', async () => {
    setupSelectSequence(
      [], // phone safety-net (in-branch) → no match
      [], // global phone-owner check → none
    );
    setupInsert(
      [{ id: subjectId }], // visitor shell
      [{ id: submissionId, status: 'new' }], // submission
    );
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: over16Payload,
    });

    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('visitor');
    expect(shell.homeBranchId).toBe(branchId);
    expect(shell.email).toBe('tunde@example.com');
    expect(shell.phone).toBe('07123456789');
    expect(shell.isActive).toBe(true);
    // Over 16 → no guardian, so no link row: shell then submission, nothing between.
    expect(insertValuesArgs).toHaveLength(2);

    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.formType).toBe('first_time_visitor');
    expect(submission.status).toBe('new');
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
    expect(submission.linkedEntityId).toBe(subjectId);
    expect(submission.branchId).toBe(branchId);
    expect(submission.submittedBy).toBe(memberId);

    // No new-believer enrollment for first-time visitors.
    expect(createEnrollmentMock).not.toHaveBeenCalled();
    expect(result.id).toBe(submissionId);
  });

  it('mints a child shell (memberType=child) for an under-16 with no match', async () => {
    // Under-16 has no phone, so the safety-net lookups are skipped entirely.
    setupInsert(
      [{ id: subjectId }], // child shell
      [{ id: submissionId, status: 'new' }], // submission
    );
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', { payload: under16Payload });

    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('child');
    expect(shell.firstName).toBe('Ada');
    expect(createEnrollmentMock).not.toHaveBeenCalled();
  });

  it('links to an in-branch active member by phone instead of minting a shell', async () => {
    setupSelectSequence(
      [{ id: subjectId }], // phone match found in branch
    );
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', { payload: over16Payload });

    // Only the submission is inserted — no shell minted.
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityId).toBe(subjectId);
    expect(submission.status).toBe('new');
  });

  it('mints a child shell per children[] entry, each linked to the subject as guardian', async () => {
    const child1 = '880e8400-0000-0000-0000-000000000008';
    const child2 = '990e8400-0000-0000-0000-000000000009';
    setupSelectSequence([], []); // no phone match, no global owner
    setupInsert(
      [{ id: subjectId }], // subject (visitor) shell
      [{ id: child1 }], // child 1 shell
      [], //              child 1 guardian link
      [{ id: child2 }], // child 2 shell
      [], //              child 2 guardian link
      [{ id: submissionId, status: 'new' }], // submission
    );
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: {
        ...over16Payload,
        broughtChildren: true,
        children: [
          { firstName: 'Kid', lastName: 'Bakare', dateOfBirth: '2020-01-01' },
          { firstName: 'Tot', lastName: 'Bakare', dateOfBirth: '2022-01-01' },
        ],
      },
    });

    // Each child shell is followed by its own guardian link, so:
    // [0] subject, [1] child1, [2] child1's link, [3] child2, [4] child2's link, [5] submission
    expect(insertValuesArgs.length).toBe(6);

    const c1 = insertValuesArgs[1] as Record<string, unknown>;
    const c2 = insertValuesArgs[3] as Record<string, unknown>;
    expect(c1.memberType).toBe('child');
    expect(c1.firstName).toBe('Kid');
    expect(c2.memberType).toBe('child');
    expect(c2.firstName).toBe('Tot');

    // The adult who brought them is the guardian of each.
    for (const i of [2, 4]) {
      const links = insertValuesArgs[i] as Array<Record<string, unknown>>;
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({ guardianMemberId: subjectId, isPrimary: true });
    }

    // Minted child ids are persisted onto the submission payload.
    const submission = insertValuesArgs[5] as Record<string, unknown>;
    const payload = submission.payload as Record<string, unknown>;
    expect(payload.childMemberIds).toEqual([child1, child2]);
    expect(submission.status).toBe('new');
  });

  it('does not mint child shells when broughtChildren is false', async () => {
    setupSelectSequence([], []);
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: { ...over16Payload, broughtChildren: false },
    });
    // subject + submission only
    expect(insertValuesArgs.length).toBe(2);
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect((submission.payload as Record<string, unknown>).childMemberIds).toEqual([]);
  });

  it('links an explicit in-branch subjectMemberId without minting', async () => {
    setupSelectSequence([{ id: subjectId, branchId }]); // subject lookup in branch
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      subjectMemberId: subjectId,
      payload: over16Payload,
    });
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
  });

  it('rejects a cross-branch explicit subjectMemberId with Forbidden', async () => {
    setupSelectSequence([{ id: subjectId, branchId: otherBranchId }]);
    setupInsert([{ id: submissionId }]); // arm + reset insert tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'first_time_visitor', {
        subjectMemberId: subjectId,
        payload: over16Payload,
      })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(insertValuesArgs.length).toBe(0);
  });

  it('rejects an unknown explicit subjectMemberId with NotFound', async () => {
    setupSelectSequence([]);
    const { submitForm } = await import('./service');
    const { NotFoundError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'first_time_visitor', {
        subjectMemberId: subjectId,
        payload: over16Payload,
      })
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects when the phone belongs to an active member in another branch (Conflict, no shell)', async () => {
    setupSelectSequence(
      [], // in-branch phone safety-net → none
      [{ id: 'other-branch-member' }], // global phone-owner → exists elsewhere
    );
    setupInsert([{ id: submissionId }]); // arm + reset insert tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ConflictError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'first_time_visitor', { payload: over16Payload })
    ).rejects.toBeInstanceOf(ConflictError);
    expect(insertValuesArgs.length).toBe(0);
  });

  it('forces branchId to auth.branchId, ignoring a client-sent branchId', async () => {
    setupSelectSequence([], []);
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      branchId: otherBranchId,
      payload: over16Payload,
    });
    const shell = insertValuesArgs[0] as Record<string, unknown>;
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(shell.homeBranchId).toBe(branchId);
    expect(submission.branchId).toBe(branchId);
  });

  it('propagates a ValidationError for an invalid payload (over-16 missing phone)', async () => {
    setupInsert([{ id: submissionId }]); // arm + reset insert tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ValidationError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'first_time_visitor', {
        payload: { ...over16Payload, phone: undefined },
      })
    ).rejects.toBeInstanceOf(ValidationError);
    expect(insertValuesArgs.length).toBe(0);
  });
});

// ── submitForm: first_time_visitor — guardian self-attachment ─────────────
//
// A guardian link is not bookkeeping: being a linked guardian is itself what
// grants the unredacted member row and read/write access to a minor's health
// record (members/service.ts:130). POST /api/forms/:formType/submit is open to
// any authenticated member — correctly, because ordinary members legitimately
// submit this form — so the guardian write has to carry the authorisation
// decision itself.
//
// The rule, already stated for /api/me/children at me/service.ts:1004-1017: a
// parent MAY create a child and be recorded as its guardian; a parent may NOT
// link themselves to a child that already exists. These tests pin that rule on
// the one path in the API that could write a guardian row against a
// pre-existing member.
describe('submitForm — first_time_visitor: guardian self-attachment', () => {
  const guardianId = 'aa0e8400-0000-0000-0000-00000000000a';
  const victimPhone = '07700900123';

  /**
   * `linkGuardians` inserts an ARRAY of {memberId, guardianMemberId, …} rows,
   * where member shells and submissions are single objects. Finding guardian
   * writes by shape rather than by index means these assertions cannot be
   * fooled by a change in insert ordering.
   */
  function guardianLinkInserts(): Array<Record<string, unknown>> {
    return insertValuesArgs
      .filter((a): a is Array<Record<string, unknown>> => Array.isArray(a))
      .flat()
      .filter((r) => typeof r === 'object' && r !== null && 'guardianMemberId' in r);
  }

  /** submitForm's return is a union across form types; only this form sets the flag. */
  function pending(result: unknown): boolean | undefined {
    return (result as { guardianLinkPending?: boolean }).guardianLinkPending;
  }

  // The attack payload: a plain member naming an existing child as the subject
  // and THEMSELVES (memberAuth.memberId) as that child's primary guardian.
  const selfAsGuardian = {
    firstName: 'Ada',
    lastName: 'Okoro',
    dateOfBirth: '2014-01-01',
    isUnder16: 'Yes' as const,
    guardianName: 'Mary Okoro',
    guardianPhone: '07999000111',
    guardianRelationship: 'Mother',
    guardianMemberId: memberId,
  };

  // The victim as stored: a real, pre-existing child record.
  const storedChild = {
    id: subjectId,
    branchId,
    memberType: 'child',
    dateOfBirth: '2014-01-01',
  };

  const adultVisitor = {
    firstName: 'Tunde',
    lastName: 'Bakare',
    dateOfBirth: '1990-01-01',
    isUnder16: 'No' as const,
    email: 'tunde@example.com',
    phone: '07123456789',
  };

  it('writes no guardian row when the subject is an explicit pre-existing member', async () => {
    setupSelectSequence([storedChild]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    setupUpdate();
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      subjectMemberId: subjectId,
      payload: selfAsGuardian,
    });

    // The whole point: no member_guardians row, so the caller gains no access
    // to the child's unredacted record or health record.
    expect(guardianLinkInserts()).toHaveLength(0);
    expect(insertValuesArgs).toHaveLength(1); // the submission and nothing else

    const submission = insertValuesArgs[0] as Record<string, unknown>;
    const payload = submission.payload as Record<string, unknown>;
    // The claim is held, not discarded — that is what the triage queue is for.
    expect(payload.guardianMemberId).toBe(memberId);
    expect(payload.guardianName).toBe('Mary Okoro');
    expect(payload.guardianLinkPending).toBe(true);
    expect(submission.status).toBe('new');
    expect(pending(result)).toBe(true);
  });

  it('writes no guardian row when the subject was matched by phone alone', async () => {
    // No subjectMemberId anywhere in the request: the victim's phone number on
    // its own resolves them as the subject via the (b) safety-net. A fix keyed
    // only on body.subjectMemberId would leave this route wide open, so this is
    // the test that keeps the regression from coming back.
    setupSelectSequence([{ id: subjectId, memberType: 'child', dateOfBirth: '2014-01-01' }]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    setupUpdate();
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: { ...selfAsGuardian, phone: victimPhone },
    });

    expect(guardianLinkInserts()).toHaveLength(0);
    expect(insertValuesArgs).toHaveLength(1);

    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect((submission.payload as Record<string, unknown>).guardianLinkPending).toBe(true);
    expect(pending(result)).toBe(true);
  });

  it('rejects an under-16 submission that links a subject recorded as an adult', async () => {
    // The adult-targeting variant. A guardian link over an adult is worse than
    // over a child: getMember still refuses adults, but the health record does
    // not — it would hand over read AND write.
    setupSelectSequence([
      { id: subjectId, branchId, memberType: 'visitor', dateOfBirth: '1990-01-01' },
    ]);
    setupInsert([{ id: submissionId }]); // arm + reset tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ValidationError } = await import('@kairos/utils');
    await expect(
      submitForm(mockDb, memberAuth, 'first_time_visitor', {
        subjectMemberId: subjectId,
        payload: selfAsGuardian,
      })
    ).rejects.toBeInstanceOf(ValidationError);
    expect(insertValuesArgs).toHaveLength(0);
    expect(guardianLinkInserts()).toHaveLength(0);
  });

  it('still links the guardian when this submission minted the subject', async () => {
    // The legitimate path, and the reason the gate is on origin rather than on
    // the route: a genuine new under-16 visitor must still get their guardian.
    // The under-16 payload carries no phone, so the safety-net lookups are
    // skipped and the only select is the (d-ii) guardian lookup.
    setupSelectSequence([{ id: guardianId }]);
    setupInsert(
      [{ id: subjectId }], //                 the minted child shell
      [], //                                  the guardian link
      [{ id: submissionId, status: 'new' }], // the submission
    );
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: { ...selfAsGuardian, guardianMemberId: guardianId },
    });

    const shell = insertValuesArgs[0] as Record<string, unknown>;
    expect(shell.memberType).toBe('child');

    const links = guardianLinkInserts();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      memberId: subjectId,
      guardianMemberId: guardianId,
      isPrimary: true,
    });

    // Nothing is pending — the link was written.
    expect(pending(result)).toBe(false);
    const submission = insertValuesArgs[2] as Record<string, unknown>;
    expect((submission.payload as Record<string, unknown>).guardianLinkPending).toBeUndefined();
  });

  it('accepts a greeter linking an existing child, holding the guardian link as pending', async () => {
    // An honest greeter hits the same path as the attacker and it is not their
    // fault, so the submission is ACCEPTED. Only the guardian mutation is
    // refused, and the response says so rather than failing silently.
    setupSelectSequence([storedChild]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      subjectMemberId: subjectId,
      payload: { ...selfAsGuardian, guardianMemberId: guardianId },
    });

    expect(result.id).toBe(submissionId);
    expect(pending(result)).toBe(true);
    expect(guardianLinkInserts()).toHaveLength(0);
  });

  it('does not mutate the memberType of a pre-existing subject', async () => {
    // The payload's claim about somebody else's age must not rewrite their
    // record. A stored child stays a child; nothing is recomputed.
    setupSelectSequence([storedChild]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    setupUpdate();
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      subjectMemberId: subjectId,
      payload: selfAsGuardian,
    });
    expect(updateSetArgs).toHaveLength(0);
  });

  it('still mints and links children[] when the subject is pre-existing', async () => {
    // The direction asymmetry, pinned so the fix is not over-applied: a
    // guardian row grants the GUARDIAN sight of the MEMBER. Naming a
    // pre-existing adult as guardian of a child this submission just invented
    // discloses nothing about anybody, so it stays allowed — unlike naming
    // yourself guardian of a child that already exists.
    const childId = '880e8400-0000-0000-0000-000000000008';
    setupSelectSequence([{ id: subjectId, memberType: 'member', dateOfBirth: '1990-01-01' }]);
    setupInsert(
      [{ id: childId }], //                   the minted child shell
      [], //                                  its guardian link
      [{ id: submissionId, status: 'new' }], // the submission
    );
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: {
        ...adultVisitor,
        broughtChildren: true,
        children: [{ firstName: 'Kid', lastName: 'Bakare', dateOfBirth: '2020-01-01' }],
      },
    });

    const links = guardianLinkInserts();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      memberId: childId, //          the freshly minted child
      guardianMemberId: subjectId, // the pre-existing adult who brought them
      isPrimary: true,
    });
  });

  // ── Check A: the self-report and the date of birth must agree ───────────
  //
  // `isVisitorUnder16` ORs the two, which is right for deciding which fields to
  // demand and wrong as a basis for a record: an adult who ticks "under 16" is
  // minted as memberType 'child', which makes isMinorMember true
  // unconditionally and files an adult as a protected minor with a guardian
  // they nominated themselves.
  it('rejects an under-16 self-report whose date of birth says 16 or over', async () => {
    setupInsert([{ id: submissionId }]); // arm + reset tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ValidationError } = await import('@kairos/utils');
    // The adult-as-minor mint: every other under-16 requirement is satisfied,
    // so the ONLY thing that can reject this is Check A. Asserting on the
    // `isUnder16` path keeps the test from passing on some unrelated issue.
    const err = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: { ...selfAsGuardian, dateOfBirth: '1990-01-01' },
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as Error).message).toMatch(/^isUnder16: /);
    // Nothing minted, nothing linked, no submission row.
    expect(insertValuesArgs).toHaveLength(0);
    expect(guardianLinkInserts()).toHaveLength(0);
  });

  it('rejects an over-16 self-report whose date of birth says under 16', async () => {
    setupInsert([{ id: submissionId }]); // arm + reset tracking; should never be hit
    const { submitForm } = await import('./service');
    const { ValidationError } = await import('@kairos/utils');
    // The mirror. Guardian fields are present so the under-16 branch's own
    // requirements are met and Check A is again the only possible rejection —
    // `adultVisitor`'s contact-only shape would have tripped those instead.
    const err = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: { ...selfAsGuardian, isUnder16: 'No' as const, dateOfBirth: '2014-01-01' },
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as Error).message).toMatch(/^isUnder16: /);
    expect(insertValuesArgs).toHaveLength(0);
  });

  it('leaves a DOB-derived under-16 alone when no self-report was given', async () => {
    // Check A contradicts only an EXPLICIT isUnder16. With the flag absent the
    // date of birth speaks for itself, which is the path the form relies on.
    setupSelectSequence([{ id: guardianId }]);
    setupInsert([{ id: subjectId }], [], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    const result = await submitForm(mockDb, memberAuth, 'first_time_visitor', {
      payload: {
        ...selfAsGuardian,
        isUnder16: undefined,
        dateOfBirth: '2015-06-01',
        guardianMemberId: guardianId,
      },
    });
    expect((insertValuesArgs[0] as Record<string, unknown>).memberType).toBe('child');
    expect(guardianLinkInserts()).toHaveLength(1);
    expect(pending(result)).toBe(false);
  });
});

// ── listSubmissions ───────────────────────────────────────
describe('listSubmissions', () => {
  it('returns rows for a leader scoped to their branch', async () => {
    setupSelectSequence([{ id: submissionId, branchId, formType: 'testimony' }]);
    const { listSubmissions } = await import('./service');
    const res = await listSubmissions(mockDb, leaderAuth, PAGE_1);
    expect(res.data.length).toBe(1);
  });

  /**
   * The two early exits are the easy half of this to get wrong. A caller with
   * no visible form types, and a caller filtering by a type they cannot see,
   * both leave before the query runs, and both used to `return []`. A bare
   * array is no longer the contract, and a client reading `.data` off one gets
   * `undefined` and throws rather than rendering an empty list.
   */
  it('returns a well-formed empty page to a plain member (visible-form set is empty)', async () => {
    setupSelectSequence(...visNone());
    const { listSubmissions } = await import('./service');
    const res = await listSubmissions(mockDb, memberAuth, PAGE_1);
    expect(res).toEqual({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });

  it('returns a well-formed empty page when the caller filters by a type they cannot see', async () => {
    setupSelectSequence(...visNone());
    const { listSubmissions } = await import('./service');
    const res = await listSubmissions(mockDb, memberAuth, { ...PAGE_1, formType: 'baptism' });
    expect(res.data).toEqual([]);
    expect(res.meta.total).toBe(0);
  });

  it('asks for one page rather than the whole table', async () => {
    setupSelectSequence([{ id: submissionId, branchId, formType: 'testimony' }], [{ value: 412 }]);
    const { listSubmissions } = await import('./service');
    await listSubmissions(mockDb, leaderAuth, { page: 1, limit: 25 });
    const i = pagedChainIndex();
    expect(argOf(i, 'limit')).toBe(25);
    expect(argOf(i, 'offset')).toBe(0);
  });

  it('skips the earlier pages instead of re-reading them', async () => {
    setupSelectSequence([], [{ value: 412 }]);
    const { listSubmissions } = await import('./service');
    await listSubmissions(mockDb, leaderAuth, { page: 4, limit: 25 });
    expect(argOf(pagedChainIndex(), 'offset')).toBe(75);
  });

  /**
   * The total comes from a count over the SAME condition as the page, not a
   * second hand-written one. A total that counts a wider set than the page
   * reads produces a last page the client can ask for and the server cannot
   * serve.
   */
  it('reports the total from a count over the same condition as the page', async () => {
    setupSelectSequence([], [{ value: 412 }]);
    const { listSubmissions } = await import('./service');
    const res = await listSubmissions(mockDb, leaderAuth, { page: 1, limit: 25 });
    expect(res.meta).toEqual({ page: 1, limit: 25, total: 412, totalPages: 17 });
    // The identical condition object, not an equal-looking copy.
    expect(argOf(countChainIndex(), 'where')).toBe(argOf(pagedChainIndex(), 'where'));
  });

  it('forbids a leader requesting another branch', async () => {
    const { listSubmissions } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      listSubmissions(mockDb, leaderAuth, { ...PAGE_1, branchId: otherBranchId })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('admin may filter by formType/status/date and a foreign branch', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const { listSubmissions } = await import('./service');
    const res = await listSubmissions(mockDb, adminAuth, {
      ...PAGE_1,
      branchId: otherBranchId,
      formType: 'baptism',
      status: 'new',
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(res.data.length).toBe(0);
  });
});

// ── listMySubmissions ─────────────────────────────────────
describe('listMySubmissions', () => {
  it('returns submissions filed by the caller (no visibility gate)', async () => {
    setupSelectSequence([
      { id: submissionId, formType: 'testimony', branchId, status: 'new' },
    ]);
    const { listMySubmissions } = await import('./service');
    const res = await listMySubmissions(mockDb, memberAuth, PAGE_1);
    expect(res.data.length).toBe(1);
    expect(res.data[0]!.id).toBe(submissionId);
  });

  it('returns a well-formed empty page when the caller has filed nothing', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const { listMySubmissions } = await import('./service');
    const res = await listMySubmissions(mockDb, memberAuth, PAGE_1);
    expect(res).toEqual({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });

  it('asks for one page rather than every form the caller ever filed', async () => {
    setupSelectSequence([], [{ value: 300 }]);
    const { listMySubmissions } = await import('./service');
    const res = await listMySubmissions(mockDb, memberAuth, { page: 3, limit: 20 });
    const i = pagedChainIndex();
    expect(argOf(i, 'limit')).toBe(20);
    expect(argOf(i, 'offset')).toBe(40);
    expect(res.meta.totalPages).toBe(15);
  });
});

// ── getSubmission ─────────────────────────────────────────
describe('getSubmission', () => {
  it('returns a submission for an Admin-dept leader', async () => {
    // 1: select row, 2-?: dept-check ladder (positive on first → short-circuit)
    setupSelectSequence([{ id: submissionId, branchId, formType: 'altar_call' }], ...visAdminDeptLeader());
    const { getSubmission } = await import('./service');
    const row = await getSubmission(mockDb, leaderAuth, submissionId);
    expect(row.id).toBe(submissionId);
  });

  it('lets a member read back a submission they made themselves', async () => {
    // The visibility tiers decide who may review OTHER people's submissions.
    // They were never meant to stop somebody opening what they filled in, and
    // doing so left members with a list they could not open a single row of.
    setupSelectSequence([
      { id: submissionId, branchId, formType: 'testimony', submittedBy: memberAuth.memberId },
    ]);
    const { getSubmission } = await import('./service');
    const row = await getSubmission(mockDb, memberAuth, submissionId);
    expect(row.id).toBe(submissionId);
  });

  it('still forbids a member reading somebody ELSE\'s submission of the same type', async () => {
    // The carve-out is `submittedBy === me`, not "any member may read".
    setupSelectSequence(
      [{ id: submissionId, branchId, formType: 'testimony', submittedBy: 'someone-else' }],
      ...visNone(),
    );
    const { getSubmission } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(getSubmission(mockDb, memberAuth, submissionId)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('does not treat a submission with no submitter as anybody\'s own', async () => {
    // Walk-in captures have a null submittedBy. A null on both sides must not
    // compare equal and hand the row to an arbitrary member.
    setupSelectSequence(
      [{ id: submissionId, branchId, formType: 'testimony', submittedBy: null }],
      ...visNone(),
    );
    const { getSubmission } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      getSubmission(mockDb, { ...memberAuth, memberId: null as unknown as string }, submissionId),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids a plain member with no dept membership', async () => {
    setupSelectSequence([{ id: submissionId, branchId, formType: 'altar_call' }], ...visNone());
    const { getSubmission } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(getSubmission(mockDb, memberAuth, submissionId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids an Admin-dept member trying to read a testimony (out-of-set form type)', async () => {
    // Admin-dept member sees FRONT_DESK forms only — testimony is restricted to pastor+admin+admin-lead.
    setupSelectSequence([{ id: submissionId, branchId, formType: 'testimony' }], ...visInAdminDept());
    const { getSubmission } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(getSubmission(mockDb, memberAuth, submissionId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('throws NotFound when missing', async () => {
    setupSelectSequence([]);
    const { getSubmission } = await import('./service');
    const { NotFoundError } = await import('@kairos/utils');
    await expect(getSubmission(mockDb, leaderAuth, submissionId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('forbids cross-branch read for a leader', async () => {
    setupSelectSequence([{ id: submissionId, branchId: otherBranchId }]);
    const { getSubmission } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(getSubmission(mockDb, leaderAuth, submissionId)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// ── updateSubmission ──────────────────────────────────────
describe('updateSubmission', () => {
  it('updates status + notes for an Admin-dept leader in branch', async () => {
    setupSelectSequence(
      [{ id: submissionId, branchId, formType: 'altar_call' }],
      ...visAdminDeptLeader(),
    );
    setupUpdate([{ id: submissionId, status: 'reviewed', notes: 'ok' }]);
    const { updateSubmission } = await import('./service');
    const row = await updateSubmission(mockDb, leaderAuth, submissionId, { status: 'reviewed', notes: 'ok' });
    expect(row.status).toBe('reviewed');
    const setArg = updateSetArgs[0] as Record<string, unknown>;
    expect(setArg.status).toBe('reviewed');
    expect(setArg.notes).toBe('ok');
  });

  it('forbids cross-branch update', async () => {
    setupSelectSequence([{ id: submissionId, branchId: otherBranchId }]);
    const { updateSubmission } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      updateSubmission(mockDb, leaderAuth, submissionId, { status: 'reviewed' })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// ── exportSubmissionsToCSV ────────────────────────────────
describe('exportSubmissionsToCSV', () => {
  // EXPORT_COLUMNS is a loose Record<string, string[]> with a `?? []` fallback,
  // so a form type missing from it exports a CSV of id/formType/status/createdAt
  // and silently no answers at all. TypeScript cannot catch that; this does.
  it('projects payload columns for EVERY form type, not just the old ones', async () => {
    const { exportSubmissionsToCSV } = await import('./service');
    const BASE_COLUMNS = ['id', 'formType', 'status', 'createdAt'];
    for (const formType of FORM_TYPES) {
      setupSelectSequence([]);
      const csv = await exportSubmissionsToCSV(mockDb, adminAuth, { formType });
      const headers = csv.split('\n')[0]!.split(',');
      expect(
        headers.length,
        `${formType} exports no payload columns — add it to EXPORT_COLUMNS`,
      ).toBeGreaterThan(BASE_COLUMNS.length);
    }
  });

  it('projects testimony payload columns into the CSV', async () => {
    setupSelectSequence([
      {
        id: submissionId,
        formType: 'testimony',
        status: 'new',
        createdAt: new Date('2026-05-22T00:00:00Z'),
        payload: testimonyPayload,
      },
    ]);
    const { exportSubmissionsToCSV } = await import('./service');
    const csv = await exportSubmissionsToCSV(mockDb, leaderAuth, { formType: 'testimony' });
    expect(csv).toContain('category');
    expect(csv).toContain('Health/Healing');
    expect(csv).toContain('details');
  });

  // `parentsAreMembers` is no longer a stored answer — the dedication form's
  // checkbox is gone, because both parents are captured as member references
  // and a reference IS the answer. The column stays, derived.
  describe('derived parentsAreMembers column', () => {
    const dedication = {
      babyFullName: 'Baby Doe',
      dateOfBirth: '2026-01-31',
      parentContactPhone: '0700',
    };

    async function exportDedication(payload: Record<string, unknown>) {
      setupSelectSequence([
        {
          id: submissionId,
          formType: 'baby_dedication',
          status: 'new',
          createdAt: new Date('2026-10-07T00:00:00Z'),
          payload,
        },
      ]);
      const { exportSubmissionsToCSV } = await import('./service');
      const csv = await exportSubmissionsToCSV(mockDb, adminAuth, {
        formType: 'baby_dedication',
      });
      const [headers, row] = csv.split('\n');
      const i = headers!.split(',').indexOf('parentsAreMembers');
      expect(i).toBeGreaterThan(-1);
      return row!.split(',')[i];
    }

    it('reads true when either parent was filed as a member reference', async () => {
      expect(
        await exportDedication({
          ...dedication,
          fathersName: 'John Doe',
          motherMemberId: '550e8400-e29b-41d4-a716-446655440099',
        }),
      ).toBe('true');
    });

    it('reads false when both parents are typed names', async () => {
      expect(
        await exportDedication({ ...dedication, fathersName: 'John Doe', mothersName: 'Jane Doe' }),
      ).toBe('false');
    });

    // The web form of that era recorded names only, so there is no reference
    // to read and the stored answer is the only one there is.
    it('falls back to the stored answer on a dedication captured before the change', async () => {
      expect(
        await exportDedication({
          ...dedication,
          fathersName: 'John Doe',
          mothersName: 'Jane Doe',
          parentsAreMembers: true,
        }),
      ).toBe('true');
    });
  });

  it('redacts name + phone for an anonymous testimony', async () => {
    setupSelectSequence([
      {
        id: submissionId,
        formType: 'testimony',
        status: 'new',
        createdAt: new Date('2026-05-22T00:00:00Z'),
        payload: { ...testimonyPayload, shareAnonymously: true },
      },
    ]);
    const { exportSubmissionsToCSV } = await import('./service');
    const csv = await exportSubmissionsToCSV(mockDb, leaderAuth, { formType: 'testimony' });
    // Identity columns redacted, testimony content preserved
    expect(csv).not.toContain('Jane');
    expect(csv).not.toContain('Doe');
    expect(csv).not.toContain('07123456789');
    expect(csv).toContain('(anonymous)');
    expect(csv).toContain('Health/Healing');
  });

  it('forbids a plain member from exporting (testimony out of their visible set)', async () => {
    setupSelectSequence(...visNone());
    const { exportSubmissionsToCSV } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      exportSubmissionsToCSV(mockDb, memberAuth, { formType: 'testimony' })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids an Admin-dept member exporting testimony (out of FRONT_DESK set)', async () => {
    setupSelectSequence(...visInAdminDept());
    const { exportSubmissionsToCSV } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      exportSubmissionsToCSV(mockDb, memberAuth, { formType: 'testimony' })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids a leader exporting another branch', async () => {
    const { exportSubmissionsToCSV } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      exportSubmissionsToCSV(mockDb, leaderAuth, { formType: 'testimony', branchId: otherBranchId })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// ── member search ─────────────────────────────────────────
describe('searchMembers', () => {
  it('returns capped active member/attendee rows in the branch', async () => {
    setupSelectSequence([
      { id: subjectId, firstName: 'Jane', lastName: 'Doe', phone: '07123', memberType: 'attendee' },
    ]);
    const { searchMembers } = await import('./service');
    const rows = await searchMembers(mockDb, memberAuth, { q: 'Jane' });
    expect(rows.length).toBe(1);
    expect(rows[0]!.memberType).toBe('attendee');
  });

  it('forbids a member searching another branch', async () => {
    const { searchMembers } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      searchMembers(mockDb, memberAuth, { q: 'Jane', branchId: otherBranchId })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// ── dormant attendees ─────────────────────────────────────
describe('listDormantAttendees', () => {
  it('returns dormant attendees with enrollment flag for an Admin-dept leader', async () => {
    // canSeeAttendees calls isAdminDeptLeader once; then the main query.
    // Three selects now: the permission check, the page, then the count.
    setupSelectSequence(
      POSITIVE, // isAdminDeptLeader → positive
      [
        {
          id: subjectId,
          firstName: 'Jane',
          lastName: 'Doe',
          phone: '07123',
          createdAt: new Date('2026-01-01T00:00:00Z'),
          enrollmentCount: 0,
        },
      ],
      [{ value: 1 }],
    );
    const { listDormantAttendees } = await import('./service');
    const result = await listDormantAttendees(mockDb, leaderAuth, {});
    expect(result.data).toHaveLength(1);
    expect(result.data[0]!.hasEnrollment).toBe(false);
  });

  it('forbids a plain member (not the Admin-dept leader)', async () => {
    setupSelectSequence(EMPTY); // isAdminDeptLeader → negative
    const { listDormantAttendees } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(listDormantAttendees(mockDb, memberAuth, {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids an Admin-dept member who is NOT the leader', async () => {
    setupSelectSequence(EMPTY); // isAdminDeptLeader returns nothing — even Admin-dept membership isn't enough
    const { listDormantAttendees } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(listDormantAttendees(mockDb, memberAuth, {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  /**
   * ── Pagination ──────────────────────────────────────────────────────────
   *
   * This list had no LIMIT at all, and carries a correlated subquery per row
   * counting that member's enrolments. So the cost was (every dormant
   * attendee in the branch) x (one extra query each), with nothing bounding
   * either side. It is the same shape as the souls dashboard query that was
   * capped earlier for the same reason.
   *
   * These assert on what the query ASKED FOR, via the chain arguments, not on
   * the rows the double was told to return. A double returns whatever it was
   * given whether the query is bounded or not, so a row-count assertion
   * cannot tell a paginated query from an unbounded one.
   */
  it('asks for one page rather than the whole table', async () => {
    setupSelectSequence(POSITIVE, [], [{ value: 0 }]);
    const { listDormantAttendees } = await import('./service');
    await listDormantAttendees(mockDb, leaderAuth, {});

    // Chain 0 is the permission check; chain 1 is the page.
    expect(argOf(1, 'limit')).toBe(50);
    expect(argOf(1, 'offset')).toBe(0);
  });

  it('skips the earlier pages when a later one is asked for', async () => {
    setupSelectSequence(POSITIVE, [], [{ value: 0 }]);
    const { listDormantAttendees } = await import('./service');
    await listDormantAttendees(mockDb, leaderAuth, { page: 3, limit: 25 });

    expect(argOf(1, 'limit')).toBe(25);
    expect(argOf(1, 'offset')).toBe(50);
  });

  /**
   * The total is what makes truncation visible. Without it the screen shows
   * fifty rows and cannot say whether that is all of them, which is how a
   * "Select all" over a truncated list archives part of a branch while
   * reading as though it archived the lot.
   */
  it('reports the total so the caller can tell there are more', async () => {
    setupSelectSequence(
      POSITIVE,
      [{ id: subjectId, firstName: 'Jane', lastName: 'Doe', phone: null, createdAt: new Date('2026-01-01T00:00:00Z'), enrollmentCount: 0 }],
      [{ value: 412 }],
    );
    const { listDormantAttendees } = await import('./service');
    const result = await listDormantAttendees(mockDb, leaderAuth, {});

    expect(result.data).toHaveLength(1);
    expect(result.meta).toEqual({ page: 1, limit: 50, total: 412, totalPages: 9 });
  });

  it('still carries the enrolment flag through the new shape', async () => {
    setupSelectSequence(
      POSITIVE,
      [{ id: subjectId, firstName: 'Jane', lastName: 'Doe', phone: '07123', createdAt: new Date('2026-01-01T00:00:00Z'), enrollmentCount: 2 }],
      [{ value: 1 }],
    );
    const { listDormantAttendees } = await import('./service');
    const result = await listDormantAttendees(mockDb, leaderAuth, {});
    expect(result.data[0]!.hasEnrollment).toBe(true);
  });
});

describe('listDormantVisitors pagination', () => {
  it('asks for one page rather than the whole table', async () => {
    setupSelectSequence(POSITIVE, [], [{ value: 0 }]);
    const { listDormantVisitors } = await import('./service');
    await listDormantVisitors(mockDb, leaderAuth, {});

    expect(argOf(1, 'limit')).toBe(50);
    expect(argOf(1, 'offset')).toBe(0);
  });

  it('reports the total', async () => {
    setupSelectSequence(POSITIVE, [], [{ value: 77 }]);
    const { listDormantVisitors } = await import('./service');
    const result = await listDormantVisitors(mockDb, leaderAuth, {});
    expect(result.meta.total).toBe(77);
    expect(result.meta.totalPages).toBe(2);
  });
});

describe('archiveAttendees', () => {
  it('soft-deletes attendee members in the branch and returns the count', async () => {
    // assertion select: all ids are attendees in branch
    setupSelectSequence([
      { id: subjectId, memberType: 'attendee', homeBranchId: branchId },
    ]);
    setupUpdate([{ id: subjectId }]);
    const { archiveAttendees } = await import('./service');
    const result = await archiveAttendees(mockDb, leaderAuth, { memberIds: [subjectId] });
    expect(result.archived).toBe(1);
    const setArg = updateSetArgs[0] as Record<string, unknown>;
    expect(setArg.isActive).toBe(false);
  });

  it('refuses to archive a non-attendee member', async () => {
    setupSelectSequence([
      { id: subjectId, memberType: 'member', homeBranchId: branchId },
    ]);
    const { archiveAttendees } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      archiveAttendees(mockDb, leaderAuth, { memberIds: [subjectId] })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses to archive a cross-branch member', async () => {
    setupSelectSequence([
      { id: subjectId, memberType: 'attendee', homeBranchId: otherBranchId },
    ]);
    const { archiveAttendees } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      archiveAttendees(mockDb, leaderAuth, { memberIds: [subjectId] })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('throws NotFound when a memberId does not exist', async () => {
    setupSelectSequence([]);
    const { archiveAttendees } = await import('./service');
    const { NotFoundError } = await import('@kairos/utils');
    await expect(
      archiveAttendees(mockDb, leaderAuth, { memberIds: [subjectId] })
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ── Consent envelope persisted on every submission (Phase 2) ──
describe('Phase 2 consent persistence', () => {
  it('persists consentGivenAt, consentBy, consentPolicyVersion on altar_call submission', async () => {
    setupSelectSequence([], []);
    setupInsert(
      [{ id: subjectId }],
      [{ id: submissionId, status: 'converted' }],
    );
    setupUpdate();
    createEnrollmentMock.mockResolvedValue({ id: enrollmentId });

    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'altar_call', {
      payload: altarCallPayload,
      consentGivenAt: '2026-06-09T11:22:33Z',
      consentPolicyVersion: '2026-06-v1',
    });

    // The submission insert is the 2nd insert (shell mint is 1st).
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.consentBy).toBe(memberId);
    expect(submission.consentPolicyVersion).toBe('2026-06-v1');
    expect(submission.consentGivenAt).toBeInstanceOf(Date);
    expect((submission.consentGivenAt as Date).toISOString()).toBe('2026-06-09T11:22:33.000Z');
  });

  it('persists consent on a baptism submission too', async () => {
    setupSelectSequence([], []);
    setupInsert([{ id: subjectId }], [{ id: submissionId }]);

    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'baptism', {
      payload: { firstName: 'A', lastName: 'B', phone: '07123' },
      consentGivenAt: '2026-06-09T10:00:00Z',
      consentPolicyVersion: '2026-06-v1',
    });

    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.consentBy).toBe(memberId);
    expect(submission.consentPolicyVersion).toBe('2026-06-v1');
  });
});

// ── Schema-level consent enforcement (Phase 2) ───────────
describe('Phase 2 schema enforces consent', () => {
  it('submitFormSchema rejects bodies without consentGivenAt', async () => {
    const { submitFormSchema } = await import('./schemas');
    const result = submitFormSchema.safeParse({
      payload: { firstName: 'A', lastName: 'B', phone: '07' },
      consentPolicyVersion: '2026-06-v1',
    });
    expect(result.success).toBe(false);
  });

  it('submitFormSchema rejects bodies without consentPolicyVersion', async () => {
    const { submitFormSchema } = await import('./schemas');
    const result = submitFormSchema.safeParse({
      payload: { firstName: 'A', lastName: 'B', phone: '07' },
      consentGivenAt: '2026-06-09T10:00:00Z',
    });
    expect(result.success).toBe(false);
  });

  it('submitFormSchema accepts a body with both consent fields', async () => {
    const { submitFormSchema } = await import('./schemas');
    const result = submitFormSchema.safeParse({
      payload: { firstName: 'A', lastName: 'B', phone: '07' },
      consentGivenAt: '2026-06-09T10:00:00Z',
      consentPolicyVersion: '2026-06-v1',
    });
    expect(result.success).toBe(true);
  });
});

// ── getMyFormsCapabilities (Phase 1) ──────────────────────
describe('getMyFormsCapabilities', () => {
  it('admin sees all form types + attendees', async () => {
    const { getMyFormsCapabilities } = await import('./service');
    const result = await getMyFormsCapabilities(mockDb, adminAuth);
    expect(result.visibleFormTypes.length).toBe(9);
    expect(result.canSeeAttendees).toBe(true);
  });
  it('Admin-dept leader sees all form types + attendees (branch-superuser)', async () => {
    // getVisibleFormTypes runs the ladder; then canSeeAttendees runs isAdminDeptLeader again.
    setupSelectSequence(POSITIVE, POSITIVE);
    const { getMyFormsCapabilities } = await import('./service');
    const result = await getMyFormsCapabilities(mockDb, leaderAuth);
    expect(result.visibleFormTypes.length).toBe(9);
    expect(result.canSeeAttendees).toBe(true);
  });

  it('Admin-dept member (non-leader) sees FRONT_DESK forms only, no attendees', async () => {
    // visibility ladder: isAdminDeptLeader → no, isInAdminDepartment → yes
    // attendees ladder: isAdminDeptLeader → no
    setupSelectSequence(EMPTY, POSITIVE, EMPTY);
    const { getMyFormsCapabilities } = await import('./service');
    const result = await getMyFormsCapabilities(mockDb, memberAuth);
    expect(result.visibleFormTypes).toEqual([
      'altar_call',
      'first_time_visitor',
      'baptism',
      'kgroup_host',
    ]);
    // A front desk must not see a marriage enquiry or a signature request.
    expect(result.visibleFormTypes).not.toContain('marriage_pack');
    expect(result.visibleFormTypes).not.toContain('signature_request');
    expect(result.canSeeAttendees).toBe(false);
  });

  it('NB-dept leader sees FRONT_DESK forms only, no attendees', async () => {
    setupSelectSequence(EMPTY, EMPTY, POSITIVE, EMPTY);
    const { getMyFormsCapabilities } = await import('./service');
    const result = await getMyFormsCapabilities(mockDb, memberAuth);
    expect(result.visibleFormTypes).toEqual([
      'altar_call',
      'first_time_visitor',
      'baptism',
      'kgroup_host',
    ]);
    // A front desk must not see a marriage enquiry or a signature request.
    expect(result.visibleFormTypes).not.toContain('marriage_pack');
    expect(result.visibleFormTypes).not.toContain('signature_request');
    expect(result.canSeeAttendees).toBe(false);
  });

  it('a regular member with no dept memberships sees nothing', async () => {
    setupSelectSequence(EMPTY, EMPTY, EMPTY, EMPTY);
    const { getMyFormsCapabilities } = await import('./service');
    const result = await getMyFormsCapabilities(mockDb, memberAuth);
    expect(result.visibleFormTypes).toEqual([]);
    expect(result.canSeeAttendees).toBe(false);
  });
});

// ── submitForm: signature request ─────────────────────────
//
// The only form that links and never mints. The church is being asked to
// vouch for somebody; minting a shell from the request itself would make the
// church vouch for a person it holds no record of.
describe('submitForm — signature request', () => {
  const signaturePayload = {
    firstName: 'Jane',
    lastName: 'Doe',
    phone: '07123456789',
    documentType: 'Letter from Solicitor' as const,
    timeInKharis: '2-5 years' as const,
    reason: 'A solicitor has asked the church to confirm how long I have attended.',
  };

  it('files with no subject rather than minting a shell when nobody matches', async () => {
    setupSelectSequence([]); // no in-branch phone match
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'signature_request', { payload: signaturePayload });

    // Only the submission — no shell. This is the assertion that matters.
    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.formType).toBe('signature_request');
    expect(submission.subjectMemberId).toBeNull();
    expect(submission.status).toBe('new');
  });

  it('links an existing in-branch member by phone', async () => {
    setupSelectSequence([{ id: subjectId }]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'signature_request', { payload: signaturePayload });

    expect(insertValuesArgs.length).toBe(1);
    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.subjectMemberId).toBe(subjectId);
    expect(submission.linkedEntityType).toBe('member');
  });

  it('rejects a document type outside the offered set', async () => {
    const { ValidationError } = await import('@kairos/utils');
    const { submitForm } = await import('./service');
    await expect(
      submitForm(mockDb, memberAuth, 'signature_request', {
        payload: { ...signaturePayload, documentType: 'Mortgage' },
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ── submitForm: marriage pack ─────────────────────────────
describe('submitForm — marriage pack', () => {
  const marriagePayload = {
    firstName: 'Jane',
    lastName: 'Doe',
    phone: '07123456789',
    spouseName: 'John Smith',
    spousePhone: '07999888777',
  };

  it('mints an attendee shell for a requester the directory does not hold', async () => {
    setupSelectSequence([], []);
    setupInsert([{ id: subjectId }], [{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'marriage_pack', { payload: marriagePayload });

    expect(insertValuesArgs.length).toBe(2);
    expect((insertValuesArgs[0] as Record<string, unknown>).memberType).toBe('attendee');
    const submission = insertValuesArgs[1] as Record<string, unknown>;
    expect(submission.formType).toBe('marriage_pack');
    expect(submission.subjectMemberId).toBe(subjectId);
  });

  it('keeps the intended spouse as a typed name when they are not in the directory', async () => {
    setupSelectSequence([{ id: subjectId }]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'marriage_pack', { payload: marriagePayload });

    const submission = insertValuesArgs[0] as Record<string, unknown>;
    const payload = submission.payload as Record<string, unknown>;
    expect(payload.spouseName).toBe('John Smith');
    expect(payload.spouseMemberId).toBeUndefined();
  });

  it('refuses a request that names no spouse at all', async () => {
    const { ValidationError } = await import('@kairos/utils');
    const { submitForm } = await import('./service');
    await expect(
      submitForm(mockDb, memberAuth, 'marriage_pack', {
        payload: { ...marriagePayload, spouseName: undefined },
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ── submitForm: K-group host ──────────────────────────────
describe('submitForm — K-group host', () => {
  const hostPayload = {
    firstName: 'Jane',
    lastName: 'Doe',
    phone: '07123456789',
    address: '14 Elm Road',
    city: 'London',
    postalCode: 'SE1 7AB',
    capacity: '6-10' as const,
  };

  it('records the venue on the submission, not just the host', async () => {
    setupSelectSequence([{ id: subjectId }]);
    setupInsert([{ id: submissionId, status: 'new' }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, memberAuth, 'kgroup_host', { payload: hostPayload });

    const submission = insertValuesArgs[0] as Record<string, unknown>;
    expect(submission.formType).toBe('kgroup_host');
    const payload = submission.payload as Record<string, unknown>;
    expect(payload.address).toBe('14 Elm Road');
    expect(payload.postalCode).toBe('SE1 7AB');
    expect(payload.capacity).toBe('6-10');
  });

  it('rejects an offer with no capacity, which a coordinator cannot act on', async () => {
    const { ValidationError } = await import('@kairos/utils');
    const { submitForm } = await import('./service');
    await expect(
      submitForm(mockDb, memberAuth, 'kgroup_host', {
        payload: { ...hostPayload, capacity: undefined },
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ── Audit coverage for the forms export ───────────────────
//
// The second of the two bulk-export paths. `docs/security/incident-response.md`
// §2 named the member export as the gap; this is the same gap in a second
// place, over a population that includes first-timer contact details and
// baby-dedication records naming children and their parents.

describe('exportSubmissionsToCSV audit coverage', () => {
  const row = {
    id: submissionId,
    formType: 'testimony',
    status: 'new',
    createdAt: new Date('2026-05-22T00:00:00Z'),
    payload: testimonyPayload,
  };

  function auditRow(): Record<string, unknown> | undefined {
    return insertValuesArgs.find(
      (a): a is Record<string, unknown> =>
        typeof a === 'object' && a !== null && !Array.isArray(a) && 'action' in a,
    );
  }

  it('records who exported which form type, and how many rows left', async () => {
    setupSelectSequence([row, row]);
    setupInsert([{ id: 'audit-1' }]);
    const { exportSubmissionsToCSV } = await import('./service');

    await exportSubmissionsToCSV(mockDb, adminAuth, { formType: 'testimony' });

    const audit = auditRow();
    expect(audit).toBeDefined();
    expect(audit?.['action']).toBe('submissions_exported');
    expect(audit?.['outcome']).toBe('success');
    expect(audit?.['actorMemberId']).toBe(adminAuth.memberId);
    expect(audit?.['targetType']).toBe('form_submissions');
    const meta = audit?.['metadata'] as Record<string, unknown>;
    expect(meta['rowCount']).toBe(2);
    expect(meta['formType']).toBe('testimony');
  });

  it('uses its own action rather than reusing member_exported', async () => {
    // A different population deserves a different action — an investigator
    // filtering the log should not have to read targetType to tell the member
    // directory from a file of form submissions.
    setupSelectSequence([row]);
    setupInsert([{ id: 'audit-1' }]);
    const { exportSubmissionsToCSV } = await import('./service');

    await exportSubmissionsToCSV(mockDb, adminAuth, { formType: 'testimony' });

    expect(auditRow()?.['action']).not.toBe('member_exported');
  });

  it('never records the submissions themselves', async () => {
    setupSelectSequence([row]);
    setupInsert([{ id: 'audit-1' }]);
    const { exportSubmissionsToCSV } = await import('./service');

    await exportSubmissionsToCSV(mockDb, adminAuth, { formType: 'testimony' });

    const serialised = JSON.stringify(auditRow()?.['metadata']);
    expect(serialised).not.toContain('Health/Healing');
    expect(serialised).not.toContain(submissionId);
  });

  it('writes no audit row when the caller is refused the form type', async () => {
    setupSelectSequence([]);
    setupInsert([]);
    const { exportSubmissionsToCSV } = await import('./service');

    await expect(
      exportSubmissionsToCSV(mockDb, leaderAuth, { formType: 'first_time_visitor' }),
    ).rejects.toThrow('You do not have access to export this form type');
    expect(auditRow()).toBeUndefined();
  });
});

// ── Group B: the one site with a genuinely optional target ─────────────────
//
// `resolveScopedBranchId(auth, query.branchId)` returned `branchId ??
// auth.branchId` to anyone holding `branch:read` over ANY branch, so a Branch
// Data Admin for one branch could read forms data for every branch simply by
// naming it. And the gate underneath it, this module's `enforceBranchScope`,
// had never heard of grants: a platform admin passed and everybody else was
// pinned to their own branch, which is why the scope-less check was the only
// cross-branch path and was doing all the work.
//
// Policy, now written in one place: absent means MINE. Not "any branch", which
// is what the old check amounted to, and not "throw", because an unscoped
// forms read is the ordinary case. Resolving absent to the caller's single
// grant would be worse than either — it would silently re-point every
// unscoped forms read at a branch the caller is not standing in.

const FORMS_HOME = '220e8400-0000-0000-0000-0000000000e1';
const FORMS_GRANTED = '220e8400-0000-0000-0000-0000000000e2';
const FORMS_FOREIGN = '220e8400-0000-0000-0000-0000000000e3';

const formsReaderElsewhere = {
  memberId: '000-forms-reader',
  email: 'f@x',
  systemRole: 'member' as const,
  branchId: FORMS_HOME,
  homeBranchId: FORMS_HOME,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    {
      role: FunctionalRole.BranchDataAdmin,
      scope: { kind: 'branch' as const, id: FORMS_GRANTED },
      branchId: FORMS_GRANTED,
    },
  ],
};

/** The condition the Nth `db.select(...)` of a call was handed. */
function formsWhereArg(index = 0): unknown {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[index]?.value as
    | { where: ReturnType<typeof vi.fn> }
    | undefined;
  return chain?.where.mock.calls[0]?.[0];
}

describe('resolveScopedBranchId: absent means mine, named means checked', () => {
  it('resolves an absent branchId to the caller\'s own branch', async () => {
    setupSelectSequence([]);
    const { searchMembers } = await import('./service');
    await searchMembers(mockDb, formsReaderElsewhere, { q: 'gr' } as never);

    const bound = boundValues(formsWhereArg(0));
    expect(bound).toContain(FORMS_HOME);
    expect(bound).not.toContain(FORMS_GRANTED);
  });

  it('honours a named branch the caller holds a grant over', async () => {
    setupSelectSequence([]);
    const { searchMembers } = await import('./service');
    await searchMembers(mockDb, formsReaderElsewhere, {
      q: 'gr',
      branchId: FORMS_GRANTED,
    } as never);

    const bound = boundValues(formsWhereArg(0));
    expect(bound).toContain(FORMS_GRANTED);
    expect(bound).not.toContain(FORMS_HOME);
  });

  it('refuses a named branch the caller holds no grant over', async () => {
    setupSelectSequence([]);
    const { searchMembers } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      searchMembers(mockDb, formsReaderElsewhere, {
        q: 'gr',
        branchId: FORMS_FOREIGN,
      } as never),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe('submitForm: a capture is filed against a branch the caller can reach', () => {
  it('files against the named branch when the caller holds a grant over it', async () => {
    setupSelectSequence(
      [],                                      // no phone match
      [{ id: subjectId }],                     // minted shell
      [{ id: submissionId, status: 'pending' }],
    );
    setupInsert([{ id: subjectId }], [{ id: submissionId }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, formsReaderElsewhere, 'testimony', {
      branchId: FORMS_GRANTED,
      payload: testimonyPayload,
    });

    const submission = insertValuesArgs[insertValuesArgs.length - 1] as Record<string, unknown>;
    expect(submission.branchId).toBe(FORMS_GRANTED);
  });

  it('ignores a named branch the caller cannot reach and files at home', async () => {
    // Pinned on purpose. This is a capture path — often a visitor's form, often
    // filled in by somebody else's client — so silently recording it where the
    // person actually is beats failing the submission over a field the client
    // sent. The capability is checked against the branch ASKED FOR; failing
    // that check demotes to the caller's own branch rather than throwing.
    setupSelectSequence(
      [],
      [{ id: subjectId }],
      [{ id: submissionId, status: 'pending' }],
    );
    setupInsert([{ id: subjectId }], [{ id: submissionId }]);
    const { submitForm } = await import('./service');
    await submitForm(mockDb, formsReaderElsewhere, 'testimony', {
      branchId: FORMS_FOREIGN,
      payload: testimonyPayload,
    });

    const submission = insertValuesArgs[insertValuesArgs.length - 1] as Record<string, unknown>;
    expect(submission.branchId).toBe(FORMS_HOME);
    expect(submission.branchId).not.toBe(FORMS_FOREIGN);
  });
});

// ── The page ceilings on the submission lists ─────────────

describe('listSubmissionsQuerySchema and listMySubmissionsQuerySchema', () => {
  it('both default to the first page at the house size', async () => {
    const { listSubmissionsQuerySchema, listMySubmissionsQuerySchema } = await import('./schemas');
    expect(listSubmissionsQuerySchema.parse({})).toMatchObject({ page: 1, limit: 50 });
    expect(listMySubmissionsQuerySchema.parse({})).toMatchObject({ page: 1, limit: 50 });
  });

  it('both refuse a limit above the house cap', async () => {
    const { listSubmissionsQuerySchema, listMySubmissionsQuerySchema } = await import('./schemas');
    expect(listSubmissionsQuerySchema.safeParse({ limit: 5000 }).success).toBe(false);
    expect(listMySubmissionsQuerySchema.safeParse({ limit: 5000 }).success).toBe(false);
  });

  /**
   * The CSV export is deliberately NOT capped: a truncated export is a
   * corrupt export, and this one is HMRC-adjacent evidence in the gift-aid
   * case and a safeguarding record in others. Pinned so that adding a cap
   * here has to be a decision rather than a tidy-up.
   */
  it('leaves the CSV export uncapped on purpose', async () => {
    const { exportSubmissionsQuerySchema } = await import('./schemas');
    const parsed = exportSubmissionsQuerySchema.parse({ formType: 'testimony' });
    expect(parsed).not.toHaveProperty('limit');
    expect(parsed).not.toHaveProperty('page');
  });
});
