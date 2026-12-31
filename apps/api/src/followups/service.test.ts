import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../notifications/concerns', () => ({ dispatchConcernsRaised: vi.fn() }));
vi.mock('../audit/service', () => ({ recordAuditEvent: vi.fn() }));

import { dispatchConcernsRaised } from '../notifications/concerns';
import { createBranchFollowup, updateBranchFollowup, listDueFollowups } from './service';
import { recordAuditEvent } from '../audit/service';
import { bdaOver, boundValues, grantedElsewhere, testAuth } from '../test-helpers';

/**
 * Branch-context follow-ups had no service test file at all, which is how the
 * concern flags came to be written to the row and dispatched to nobody. This
 * is the branch sibling of the fellowship and department cases.
 */

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit',
    'insert', 'values', 'returning', 'update', 'set', 'delete',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectIdx: number;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
} as unknown as import('@kairos/database').Database;

/**
 * The chain the most recent `db.select()` handed back.
 *
 * The Drizzle doubles never build real SQL, so the arguments passed to
 * `.orderBy()` and `.where()` are the only artefact a test can inspect. Kept
 * here rather than in each test so an assertion about ordering reads as an
 * assertion about ordering.
 */
let lastChain: Record<string, unknown> | null = null;

/** Every chain handed out, in order, so a test can say WHICH query it means. */
let chains: Array<Record<string, unknown>> = [];

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectIdx = 0;
  lastChain = null;
  chains = [];
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectIdx] ?? selectResults[selectResults.length - 1];
    selectIdx++;
    lastChain = createChain(r);
    chains.push(lastChain);
    return lastChain;
  });
}

/** What the i-th select bound in its WHERE. */
function whereOf(i: number) {
  const where = chains[i]!['where'] as ReturnType<typeof vi.fn>;
  return where.mock.calls[0]![0];
}

/**
 * Renders what `.orderBy()` was given as `<column> <direction>`.
 *
 * `asc(col)` and `desc(col)` are SQL objects whose `queryChunks` hold the
 * column and a trailing ` asc` or ` desc`, so flattening the chunks is the
 * honest read. Asserting on the object identity instead would pass for either
 * direction, which is the whole thing under test.
 */
function orderByClause(): string {
  const call = (lastChain?.orderBy as ReturnType<typeof vi.fn>).mock.calls[0];
  const chunks = (call?.[0] as { queryChunks?: unknown[] })?.queryChunks ?? [];
  return chunks
    .map((chunk) => {
      if (typeof chunk === 'string') return chunk;
      if (Array.isArray(chunk)) return chunk.join('');
      // A literal chunk (the ' asc' / ' desc' tail) is a StringChunk holding
      // its text in `value`; a column chunk carries `name`. Reading only
      // `name` silently dropped the direction, which is the one thing this
      // helper exists to show.
      const c = chunk as { value?: unknown; name?: string };
      if (Array.isArray(c.value)) return c.value.join('');
      if (typeof c.value === 'string') return c.value;
      return c.name ?? '';
    })
    .join('')
    .trim();
}

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupUpdate(result: unknown) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

const HOME = '220e8400-0000-0000-0000-00000000home';
const GRANTED = '220e8400-0000-0000-0000-0000000grant';
const memberId = '111-mem-a';
const followupId = '660e8400-0000-0000-0000-000000000099';

const adminAuth = testAuth({ systemRole: 'admin', branchId: HOME });

const baseInput = {
  memberId,
  contactMethod: 'Phone Call',
  contactStatus: 'Successful',
  type: 'contact' as const,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createBranchFollowup — scope', () => {
  it('files the row under the subject branch, not the caller branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: GRANTED }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, baseInput);

    const values = vi.mocked(mockDb.insert).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    // An admin acting across branches must not file it under theirs.
    expect(values['values']!.mock.calls[0]![0]).toMatchObject({
      branchId: GRANTED,
      contextKind: 'branch',
    });
  });

  it('refuses a caller whose grant is for a different branch', async () => {
    // The subject row, then an EMPTY assignment lookup. The second result is
    // spelled out because the sequence helper repeats its last forever: a bare
    // one-result sequence would hand the assignment query the member row back
    // and the caller would read as an assignee.
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }], []);
    // Granted over GRANTED, standing in HOME. A grant is effective only where
    // it was granted, so this must not reach the caller's own branch either.
    const auth = grantedElsewhere({ home: HOME, granted: GRANTED });
    await expect(createBranchFollowup(mockDb, auth, baseInput)).rejects.toThrow(
      /Only branch leadership, or someone assigned this member/,
    );
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('admits a caller granted over the subject branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: GRANTED }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    const auth = testAuth({ branchId: HOME, grants: [bdaOver(GRANTED)] });
    await expect(createBranchFollowup(mockDb, auth, baseInput)).resolves.toMatchObject({
      id: followupId,
    });
  });

  it('throws NotFound for an unknown member, before any authority check', async () => {
    setupSelectSequence([]);
    const auth = grantedElsewhere({ home: HOME, granted: GRANTED });
    await expect(createBranchFollowup(mockDb, auth, baseInput)).rejects.toThrow(
      'Member not found',
    );
  });
});

describe('createBranchFollowup — raising a concern', () => {
  function lastConcernCall() {
    const calls = vi.mocked(dispatchConcernsRaised).mock.calls;
    return calls[calls.length - 1]?.[1];
  }

  it('announces a safeguarding concern against the subject branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: GRANTED }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: true },
    ]);
    await createBranchFollowup(mockDb, adminAuth, {
      ...baseInput,
      safeguardingConcern: true,
    });
    // The branch the concern is ABOUT, which is where its Safeguarding Lead
    // and Main Pastor sit. Not the branch the caller happens to stand in.
    expect(lastConcernCall()).toEqual({
      branchId: GRANTED,
      followupId,
      welfare: false,
      safeguarding: true,
    });
  });

  it('announces a welfare concern', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: true, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, { ...baseInput, welfareConcern: true });
    expect(lastConcernCall()).toMatchObject({ welfare: true, safeguarding: false });
  });

  it('announces both when both are ticked', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: true, safeguardingConcern: true },
    ]);
    await createBranchFollowup(mockDb, adminAuth, {
      ...baseInput,
      welfareConcern: true,
      safeguardingConcern: true,
    });
    expect(lastConcernCall()).toMatchObject({ welfare: true, safeguarding: true });
  });

  it('announces nothing for an ordinary follow-up', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, baseInput);
    expect(lastConcernCall()).toMatchObject({ welfare: false, safeguarding: false });
  });

  it('reads the flags off the written row, not off the input', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    // The row is the record. If a default or a trigger ever disagreed with
    // the input, the announcement must follow what was actually stored.
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, {
      ...baseInput,
      safeguardingConcern: true,
    });
    expect(lastConcernCall()).toMatchObject({ safeguarding: false });
  });
});

// ── updateBranchFollowup ──────────────────────────────────
//
// The correction path. Decided 12/12/2026: follow-ups are corrected, never
// deleted, so this is the only way a mistake on a branch follow-up is fixed
// and the only way a concern leaves the inbox.

const branchRow = {
  id: followupId,
  branchId: HOME,
  contextKind: 'branch',
  welfareConcern: false,
  safeguardingConcern: false,
};

describe('updateBranchFollowup', () => {
  function patchSent() {
    const chain = vi.mocked(mockDb.update).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    return chain['set']!.mock.calls[0]![0] as Record<string, unknown>;
  }

  it('corrects the notes on a branch follow-up', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([{ ...branchRow, notes: 'corrected' }]);
    const result = await updateBranchFollowup(mockDb, adminAuth, followupId, {
      notes: 'corrected',
    });
    expect(patchSent()['notes']).toBe('corrected');
    expect(result).toMatchObject({ id: followupId });
  });

  it('writes every field the schema accepts', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([branchRow]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      type: 'visit',
      visitOutcome: 'present',
      contactReached: true,
      interestLevel: 'interested',
      durationMinutes: 20,
    });
    // The twin services shipped an update that declared twelve fields and
    // wrote none of them. Written down here so this one cannot repeat it.
    expect(patchSent()).toMatchObject({
      type: 'visit',
      visitOutcome: 'present',
      contactReached: true,
      interestLevel: 'interested',
      durationMinutes: 20,
    });
  });

  it('writes the concern flags to the patch, both ways', async () => {
    setupSelectSequence([{ ...branchRow, welfareConcern: true }]);
    setupUpdate([{ ...branchRow, welfareConcern: false, safeguardingConcern: true }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      welfareConcern: false,
      safeguardingConcern: true,
    });
    // Asserted on the PATCH, not on the row the double hands back. The twin
    // services shipped an update whose patch silently omitted these two, and
    // every test that read the returned row passed anyway: the double had
    // been told what to return. A mutation removing these two lines from the
    // branch service survived the first version of this suite for the same
    // reason.
    expect(patchSent()).toMatchObject({
      welfareConcern: false,
      safeguardingConcern: true,
    });
  });

  it('refuses a fellowship-context row', async () => {
    setupSelectSequence([{ ...branchRow, contextKind: 'fellowship' }]);
    // Context is declared at the point of writing and never inferred. Editing
    // across the boundary would make attribution ambiguous in exactly the
    // records where it matters.
    await expect(
      updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found in the branch context');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('refuses a caller granted over a different branch', async () => {
    setupSelectSequence([{ ...branchRow, branchId: HOME }], []);
    const auth = grantedElsewhere({ home: HOME, granted: GRANTED });
    // A grant is effective only where it was granted, and the branch checked
    // is the record's, not the caller's.
    await expect(
      updateBranchFollowup(mockDb, auth, followupId, { notes: 'x' }),
    ).rejects.toThrow(/Only branch leadership, or someone assigned this member/);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('throws NotFound for an unknown id', async () => {
    setupSelectSequence([]);
    await expect(
      updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found');
  });
});

describe('updateBranchFollowup — a concern leaving the inbox is written down', () => {
  function auditedMetadata() {
    const call = vi.mocked(recordAuditEvent).mock.calls[0]?.[1];
    return call?.metadata as Record<string, unknown> | undefined;
  }

  it('records unticking a safeguarding concern', async () => {
    setupSelectSequence([{ ...branchRow, safeguardingConcern: true }]);
    setupUpdate([{ ...branchRow, safeguardingConcern: false }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      safeguardingConcern: false,
    });
    // This is the delete we took away. Without the row, the removal is
    // indistinguishable from a concern never having been raised.
    expect(auditedMetadata()).toMatchObject({ safeguardingConcern: 'removed' });
  });

  it('records ticking one too', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([{ ...branchRow, welfareConcern: true }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, { welfareConcern: true });
    // A concern raised on an edit is invisible in the row's created_at.
    expect(auditedMetadata()).toMatchObject({ welfareConcern: 'raised' });
  });

  it('carries no concern detail', async () => {
    setupSelectSequence([{ ...branchRow, safeguardingConcern: true }]);
    setupUpdate([{ ...branchRow, safeguardingConcern: false, notes: 'bruising on the arm' }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      safeguardingConcern: false,
      notes: 'bruising on the arm',
    });
    // An audit log holding special-category data is a second copy of it under
    // a different retention period and a different access rule.
    expect(JSON.stringify(auditedMetadata())).not.toContain('bruising');
  });

  it('writes nothing when neither flag moved', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([branchRow]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'typo' });
    // A log that fires on every edit is a log nobody reads.
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});

// ── listDueFollowups ──────────────────────────────────────

/**
 * The branch-wide due queue had no service test at all, which is how it came
 * to be ordered newest-due-first with a 50-row default — the combination that
 * hides the people who have waited longest behind the people who have waited
 * a day.
 */
describe('listDueFollowups', () => {
  it('orders by the oldest due date first, so the cap hides the quiet rows and not the urgent ones', async () => {
    setupSelectSequence([]);
    await listDueFollowups(mockDb, adminAuth, { limit: 50 });

    // `desc` here would mean the most overdue person sorts last and falls off
    // the end of a capped page. Ruled 14/12/2026.
    expect(orderByClause()).toBe('next_follow_up_date asc');
  });

  it('passes the caller\'s limit through to the query rather than fetching the table', async () => {
    setupSelectSequence([]);
    await listDueFollowups(mockDb, adminAuth, { limit: 25 });

    // Capped, not paginated: there is no `page` on this route. The cap is the
    // only thing standing between this and an unbounded read, so a change
    // that drops it should fail here.
    expect(lastChain!.limit).toHaveBeenCalledWith(25);
  });

  it('refuses a non-admin who names a branch that is not theirs', async () => {
    const auth = testAuth({ branchId: HOME });
    setupSelectSequence([]);
    await expect(
      listDueFollowups(mockDb, auth, { limit: 50, branchId: GRANTED }),
    ).rejects.toThrow('your own branch');
    // Refused before the query is built, not filtered afterwards.
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  /**
   * Deliberately NOT asserting that a grant-holder reaches their granted
   * branch here, even though that is the rule.
   *
   * `resolveQueueBranch` reads `requested !== auth.branchId` and consults no
   * grants at all, so a Branch Data Admin granted over GRANTED is refused for
   * GRANTED today. That is one of the scope-less sites the RBAC sweep exists
   * to fix, and it restructures this function. A test written to today's
   * answer would pass and green-lock the defect; a test written to the right
   * answer would fail for a reason this PR is not addressing. So the gap is
   * recorded in words instead, and the sweep should add the positive case
   * when it rewrites the resolver.
   */
  it('pins the caller to their own branch when none is named', async () => {
    // Granted over HOME and standing in it. A member with no grant is refused
    // outright by `enforceBranchWrite` — this queue is branch-level work, and
    // the mobile tab is hidden for the same reason.
    const auth = testAuth({ branchId: HOME, grants: [bdaOver(HOME)] });
    setupSelectSequence([]);
    await listDueFollowups(mockDb, auth, { limit: 50 });
    expect(mockDb.select).toHaveBeenCalled();
  });

  it('refuses a member who holds no branch grant at all', async () => {
    const auth = testAuth({ branchId: HOME });
    setupSelectSequence([]);
    await expect(listDueFollowups(mockDb, auth, { limit: 50 })).rejects.toThrow(
      'You cannot record branch follow-ups in this branch',
    );
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe('a branch follow-up cannot be deleted', () => {
  it('the service exports no delete function', async () => {
    const mod = await import('./service');
    // Decided 12/12/2026. The two group deletes that did exist were removed
    // in the same change; this one was never built and will not be.
    expect(Object.keys(mod).some((k) => k.toLowerCase().includes('delete'))).toBe(false);
  });
});

// ── The assignment tier, in the branch context ─────────────────────────────
//
// The branch context is where the Follow-Up Team works, so it carries exactly
// the people the ruling was about: those in no fellowship and no department,
// who before this could be followed up only by branch leadership.
describe('the assignment tier', () => {
  /** A Follow-Up Team member: no grants, no branch authority of any kind. */
  const estherAuth = testAuth({ memberId: 'esther-1', branchId: HOME });
  const otherMemberId = '222-mem-b';

  it('lets an assignee log on the member they hold', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }], [{ id: 'assignment-1' }]);
    setupInsert([{ id: followupId, memberId, welfareConcern: false, safeguardingConcern: false }]);

    await expect(createBranchFollowup(mockDb, estherAuth, baseInput)).resolves.toBeTruthy();
  });

  it('refuses an assignee on a member they do not hold', async () => {
    setupSelectSequence([{ id: otherMemberId, homeBranchId: HOME }], []);

    await expect(
      createBranchFollowup(mockDb, estherAuth, { ...baseInput, memberId: otherMemberId }),
    ).rejects.toThrow(/Only branch leadership, or someone assigned this member/);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('asks about the SUBJECT, not merely whether the caller holds anybody', async () => {
    setupSelectSequence([{ id: otherMemberId, homeBranchId: HOME }], [{ id: 'assignment-1' }]);
    setupInsert([{ id: followupId, memberId: otherMemberId, welfareConcern: false, safeguardingConcern: false }]);

    await createBranchFollowup(mockDb, estherAuth, { ...baseInput, memberId: otherMemberId });

    // The mock never evaluates a WHERE, so "holds Grace but not Michael"
    // cannot be expressed as a result. What CAN be checked is that the
    // question named Michael.
    expect(boundValues(whereOf(1))).toContain(otherMemberId);
  });

  it('lets an assignee raise a concern from the same form', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }], [{ id: 'assignment-1' }]);
    setupInsert([{ id: followupId, memberId, welfareConcern: false, safeguardingConcern: true }]);

    await createBranchFollowup(mockDb, estherAuth, { ...baseInput, safeguardingConcern: true });

    // Anyone who can log can flag (ruled 09/12/2026). They put something into
    // the inbox; they still cannot read it.
    expect(vi.mocked(dispatchConcernsRaised).mock.calls[0]![1]).toMatchObject({
      safeguarding: true,
    });
  });

  it('refuses an assignee editing a follow-up somebody else recorded', async () => {
    setupSelectSequence(
      [{ ...branchRow, memberId, recordedById: 'the-pastor' }],
      [{ id: 'assignment-1' }],
    );

    // A follow-up is never deletable and editing is the only fix, so letting
    // an assignee edit the pastor's notes would hand them the only mutation
    // path there is over somebody else's account of a conversation.
    await expect(
      updateBranchFollowup(mockDb, estherAuth, followupId, { notes: 'x' }),
    ).rejects.toThrow(/only edit follow-ups you recorded/i);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('lets an assignee correct their own follow-up', async () => {
    setupSelectSequence(
      [{ ...branchRow, memberId, recordedById: estherAuth.memberId }],
      [{ id: 'assignment-1' }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: false }]);

    await expect(
      updateBranchFollowup(mockDb, estherAuth, followupId, { notes: 'x' }),
    ).resolves.toBeTruthy();
  });

  it('does not narrow branch leadership to their own rows', async () => {
    setupSelectSequence([{ ...branchRow, memberId, recordedById: 'somebody-else' }]);
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: false }]);

    // The pastor corrects anybody's record, as before. Resolving the tier
    // costs them no assignment lookup at all.
    await expect(
      updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'x' }),
    ).resolves.toBeTruthy();
  });

  it('keeps the queues to branch leadership', async () => {
    setupSelectSequence([{ id: 'assignment-1' }]);

    // The queues are the assigner's view: who has arrived, who is in no group,
    // who is overdue across the whole branch. An assignee's own people reach
    // them through /api/me/followups instead. An assignment must not open the
    // branch-wide list.
    await expect(listDueFollowups(mockDb, estherAuth, { limit: 50 })).rejects.toThrow(
      'You cannot record branch follow-ups in this branch',
    );
  });
});
