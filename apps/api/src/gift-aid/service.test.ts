import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { CHURCH_SCOPE, FunctionalRole, GIFT_AID_WORDING_VERSION } from '@kairos/types';

// ── Drizzle mock ──────────────────────────────────────────
//
// Same shape as consent/service.test.ts: a chainable stub whose `then`
// resolves to a canned result, plus a queue so a function that issues several
// selects gets a different answer each time.

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'orderBy', 'limit', 'offset', 'leftJoin',
    'insert', 'values', 'returning',
    'update', 'set',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectCallIndex: number;
let insertValues: unknown[];
let updateSets: unknown[];
let insertReturning: unknown[];
let updateReturning: unknown[];

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelects(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  // Cleared so `selectChain(n)` indexes this test's selects and not the
  // accumulated results of every test before it.
  (mockDb.select as ReturnType<typeof vi.fn>).mockClear();
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1] ?? [];
    selectCallIndex++;
    return createChain(r);
  });
}

function setupInsert(returning: unknown[] = []) {
  insertValues = [];
  insertReturning = returning;
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const chain = createChain(insertReturning);
    chain['values'] = vi.fn((arg: unknown) => {
      insertValues.push(arg);
      return chain;
    });
    chain['returning'] = vi.fn(() => createChain(insertReturning));
    return chain;
  });
}

function setupUpdate(returning: unknown[] = []) {
  updateSets = [];
  updateReturning = returning;
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const chain = createChain(updateReturning);
    chain['set'] = vi.fn((arg: unknown) => {
      updateSets.push(arg);
      return chain;
    });
    chain['returning'] = vi.fn(() => createChain(updateReturning));
    return chain;
  });
}

import {
  declareMine,
  exportRegister,
  listRegister,
  getDeclarationStats,
  getMyGiftAidStatus,
  listDeclarations,
  matchDeclaration,
  recordWithdrawal,
  registerToCsv,
  submitPublicDeclaration,
  withdrawMine,
} from './service';

const MEMBER_ID = 'aaaa0000-0000-0000-0000-000000000001';
const OTHER_MEMBER_ID = 'aaaa0000-0000-0000-0000-000000000002';
const BRANCH_ID = 'bbbb0000-0000-0000-0000-000000000001';
const OTHER_BRANCH_ID = 'bbbb0000-0000-0000-0000-000000000002';
const DECLARATION_ID = 'cccc0000-0000-0000-0000-000000000001';

function auth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    memberId: MEMBER_ID,
    email: 'donor@example.com',
    systemRole: 'member',
    branchId: BRANCH_ID,
    grants: [],
    ...overrides,
  } as AuthContext;
}

const giftAidAdmin = auth({
  grants: [
    { role: FunctionalRole.GiftAidAdmin, scope: CHURCH_SCOPE, branchId: BRANCH_ID },
  ],
} as Partial<AuthContext>);

const branchAdmin = auth({
  grants: [
    {
      role: FunctionalRole.BranchAdmin,
      scope: { kind: 'branch', id: BRANCH_ID },
      branchId: BRANCH_ID,
    },
  ],
} as Partial<AuthContext>);

const platformAdmin = auth({ systemRole: 'admin' });

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: DECLARATION_ID,
    memberId: MEMBER_ID,
    branchId: BRANCH_ID,
    title: 'Mr',
    firstName: 'Ade',
    lastName: 'Bolarinwa',
    maidenName: null,
    bankAccountName: null,
    addressLine1: '12 High Street',
    addressLine2: null,
    city: 'London',
    postcode: 'SE1 2AB',
    countryCode: 'GB',
    email: 'donor@example.com',
    phone: null,
    coverage: 'past_and_future',
    coversFrom: '2022-10-30',
    singleGiftDescription: null,
    channel: 'online',
    wordingVersion: GIFT_AID_WORDING_VERSION,
    declarationText: 'I want to Gift Aid all qualifying gifts...',
    sourceIp: null,
    userAgent: null,
    declaredAt: new Date('2026-10-30T10:00:00Z'),
    capturedById: null,
    status: 'active',
    cancelledAt: null,
    cancellationMethod: null,
    cancellationNotes: null,
    cancelledById: null,
    supersededById: null,
    retentionReviewAt: null,
    isActive: true,
    createdAt: new Date('2026-10-30T10:00:00Z'),
    updatedAt: new Date('2026-10-30T10:00:00Z'),
    ...overrides,
  };
}

const declarantInput = {
  title: 'Mr',
  firstName: 'Ade',
  lastName: 'Bolarinwa',
  addressLine1: '12 High Street',
  city: 'London',
  postcode: 'se12ab',
  countryCode: 'GB',
  coverage: 'past_and_future' as const,
  confirmedDeclaration: true as const,
};

beforeEach(() => {
  setupSelects([]);
  setupInsert([]);
  setupUpdate([]);
});

// ── Authority ─────────────────────────────────────────────

describe('authority', () => {
  it('refuses a plain member every admin surface', async () => {
    await expect(
      listDeclarations(mockDb, auth(), { page: 1, limit: 25, sortOrder: 'desc' }),
    ).rejects.toThrow(/Gift Aid admins/);
  });

  it('refuses a BranchAdmin: a church target takes no hierarchical match', async () => {
    await expect(
      listDeclarations(mockDb, branchAdmin, { page: 1, limit: 25, sortOrder: 'desc' }),
    ).rejects.toThrow(/Gift Aid admins/);
  });

  it('allows a church-scoped Gift Aid Admin', async () => {
    setupSelects([row()], [{ total: 1 }]);
    const result = await listDeclarations(mockDb, giftAidAdmin, {
      page: 1,
      limit: 25,
      sortOrder: 'desc',
    });
    expect(result.total).toBe(1);
    expect(result.items[0]?.id).toBe(DECLARATION_ID);
  });

  it('allows the platform admin', async () => {
    setupSelects([], [{ total: 0 }]);
    await expect(
      listDeclarations(mockDb, platformAdmin, { page: 1, limit: 25, sortOrder: 'desc' }),
    ).resolves.toMatchObject({ total: 0 });
  });
});

describe('getDeclarationStats', () => {
  it('is gated on the same church-scoped grant as the rest of the admin surface', async () => {
    await expect(getDeclarationStats(mockDb, auth())).rejects.toThrow(/Gift Aid admins/);
    await expect(getDeclarationStats(mockDb, branchAdmin)).rejects.toThrow(/Gift Aid admins/);
  });

  it('returns the counts for the whole register', async () => {
    setupSelects([{ total: 42, active: 30, cancelled: 8, invalid: 4, unmatched: 11 }]);
    await expect(getDeclarationStats(mockDb, giftAidAdmin)).resolves.toEqual({
      total: 42,
      active: 30,
      cancelled: 8,
      invalid: 4,
      unmatched: 11,
    });
  });

  it('counts the whole table, applying none of the list filters', async () => {
    setupSelects([{ total: 42, active: 30, cancelled: 8, invalid: 4, unmatched: 11 }]);
    // `beforeEach` re-registers the implementation but keeps the call history,
    // so clear it here or `results[0]` is some earlier test's chain.
    (mockDb.select as ReturnType<typeof vi.fn>).mockClear();

    await getDeclarationStats(mockDb, giftAidAdmin);

    // One select, and no `where`: the tally describes the register, not
    // whatever the admin has the table narrowed to. If a filter ever leaks in
    // here the number silently becomes a different question.
    const select = mockDb.select as ReturnType<typeof vi.fn>;
    expect(select).toHaveBeenCalledTimes(1);
    expect(select.mock.results[0]?.value.where).not.toHaveBeenCalled();
  });

  it('reads zero rather than undefined on an empty register', async () => {
    setupSelects([]);
    await expect(getDeclarationStats(mockDb, giftAidAdmin)).resolves.toEqual({
      total: 0,
      active: 0,
      cancelled: 0,
      invalid: 0,
      unmatched: 0,
    });
  });
});

// ── Donor-facing ──────────────────────────────────────────

describe('getMyGiftAidStatus', () => {
  it('splits the active declaration from the history and blocks a second one', async () => {
    setupSelects([row(), row({ id: 'old', status: 'cancelled', cancelledAt: new Date() })]);
    const result = await getMyGiftAidStatus(mockDb, auth());
    expect(result.active?.id).toBe(DECLARATION_ID);
    expect(result.history).toHaveLength(1);
    expect(result.canDeclare).toBe(false);
  });

  it('lets a member with no declaration make one', async () => {
    setupSelects([]);
    const result = await getMyGiftAidStatus(mockDb, auth());
    expect(result.active).toBeNull();
    expect(result.canDeclare).toBe(true);
  });
});

describe('declareMine', () => {
  it('stores the rendered wording, not anything the client sent', async () => {
    setupSelects([]);
    setupInsert([row({ id: 'new' })]);
    await declareMine(mockDb, auth(), {
      ...declarantInput,
      // A crafted request trying to store wording the donor never agreed to.
      declarationText: 'I agree to nothing at all',
    } as never);

    const values = insertValues[0] as Record<string, unknown>;
    expect(values['declarationText']).toContain('I want to Gift Aid');
    expect(values['declarationText']).toContain('Kharis Ministries');
    expect(values['declarationText']).not.toContain('nothing at all');
    expect(values['wordingVersion']).toBe(GIFT_AID_WORDING_VERSION);
  });

  it('normalises the postcode to HMRC claim format at capture', async () => {
    setupSelects([]);
    setupInsert([row({ id: 'new' })]);
    await declareMine(mockDb, auth(), declarantInput as never);
    expect((insertValues[0] as Record<string, unknown>)['postcode']).toBe('SE1 2AB');
  });

  it('sets coversFrom four years back for backdated coverage', async () => {
    setupSelects([]);
    setupInsert([row({ id: 'new' })]);
    await declareMine(mockDb, auth(), declarantInput as never);
    const coversFrom = (insertValues[0] as Record<string, unknown>)['coversFrom'] as string;
    const years = new Date().getUTCFullYear() - Number(coversFrom.slice(0, 4));
    expect(years).toBe(4);
  });

  it('leaves coversFrom null when the donor declines to backdate', async () => {
    setupSelects([]);
    setupInsert([row({ id: 'new' })]);
    await declareMine(mockDb, auth(), { ...declarantInput, coverage: 'future' } as never);
    expect((insertValues[0] as Record<string, unknown>)['coversFrom']).toBeNull();
  });

  it('cancels and supersedes an existing declaration rather than editing it', async () => {
    setupSelects([row()]);
    setupInsert([row({ id: 'new-id' })]);
    await declareMine(mockDb, auth(), declarantInput as never);

    expect(updateSets).toHaveLength(1);
    const set = updateSets[0] as Record<string, unknown>;
    expect(set['status']).toBe('cancelled');
    expect(set['cancellationMethod']).toBe('online');
    expect(set['supersededById']).toBe('new-id');
    // The retention clock starts at cancellation, not at deletion.
    expect(set['retentionReviewAt']).toBeInstanceOf(Date);
  });
});

describe('withdrawMine', () => {
  it('records the date and the method, and keeps the row', async () => {
    setupSelects([row()]);
    setupUpdate([row({ status: 'cancelled', cancelledAt: new Date(), cancellationMethod: 'online' })]);
    const result = await withdrawMine(mockDb, auth(), 'No longer a taxpayer');

    const set = updateSets[0] as Record<string, unknown>;
    expect(set['status']).toBe('cancelled');
    expect(set['cancelledAt']).toBeInstanceOf(Date);
    expect(set['cancellationMethod']).toBe('online');
    expect(set['cancellationNotes']).toBe('No longer a taxpayer');
    expect(set['isActive']).toBeUndefined();
    expect(result.status).toBe('cancelled');
  });

  it('404s when nothing is in force', async () => {
    setupSelects([]);
    await expect(withdrawMine(mockDb, auth())).rejects.toThrow(/Active Gift Aid declaration/);
  });
});

// ── Public form ───────────────────────────────────────────

describe('submitPublicDeclaration', () => {
  it('records an in-force declaration with no member, when the email is unknown', async () => {
    setupSelects([]);
    setupInsert([{ id: 'new', declaredAt: new Date('2026-10-30T10:00:00Z') }]);
    const result = await submitPublicDeclaration(
      mockDb,
      { ...declarantInput, email: 'stranger@example.com' } as never,
      { sourceIp: '203.0.113.4', userAgent: 'jest' },
    );

    const values = insertValues[0] as Record<string, unknown>;
    expect(values['memberId']).toBeNull();
    expect(values['status']).toBe('active');
    expect(values['sourceIp']).toBe('203.0.113.4');
    expect(result.id).toBe('new');
  });

  it('links the declaration when the email matches an active member exactly', async () => {
    setupSelects([{ id: OTHER_MEMBER_ID, homeBranchId: OTHER_BRANCH_ID }], []);
    setupInsert([{ id: 'new', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      { ...declarantInput, email: 'donor@example.com' } as never,
      {},
    );
    const values = insertValues[0] as Record<string, unknown>;
    expect(values['memberId']).toBe(OTHER_MEMBER_ID);
    expect(values['branchId']).toBe(OTHER_BRANCH_ID);
  });

  it('stores a maiden name when one is given, and null when it is not', async () => {
    setupSelects([]);
    setupInsert([{ id: 'new', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      { ...declarantInput, email: 'stranger@example.com', maidenName: 'Okonkwo' } as never,
      {},
    );
    expect((insertValues[0] as Record<string, unknown>)['maidenName']).toBe('Okonkwo');

    insertValues.length = 0;
    setupSelects([]);
    setupInsert([{ id: 'new2', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      { ...declarantInput, email: 'stranger2@example.com' } as never,
      {},
    );
    expect((insertValues[0] as Record<string, unknown>)['maidenName']).toBeNull();
  });

  it('stores a bank account name when one is given, and null when it is not', async () => {
    setupSelects([]);
    setupInsert([{ id: 'new', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      {
        ...declarantInput,
        email: 'stranger@example.com',
        bankAccountName: 'MR A T BOLARINWA',
      } as never,
      {},
    );
    expect((insertValues[0] as Record<string, unknown>)['bankAccountName']).toBe(
      'MR A T BOLARINWA',
    );

    insertValues.length = 0;
    setupSelects([]);
    setupInsert([{ id: 'new2', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      { ...declarantInput, email: 'stranger2@example.com' } as never,
      {},
    );
    expect((insertValues[0] as Record<string, unknown>)['bankAccountName']).toBeNull();
  });

  it('leaves the declaration wording untouched by the bank account name', async () => {
    // Same reason as the maiden name, and it matters more here: a bank
    // account name is often not a legal name at all, so a declaration whose
    // stored text carried it would be a tax document naming the wrong person.
    setupSelects([]);
    setupInsert([{ id: 'new', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      {
        ...declarantInput,
        email: 'stranger@example.com',
        bankAccountName: 'MR A T BOLARINWA',
      } as never,
      {},
    );
    const values = insertValues[0] as Record<string, unknown>;
    expect(values['declarationText']).not.toContain('BOLARINWA');
    expect(values['firstName']).toBe('Ade');
  });

  it('leaves the declaration wording untouched by the maiden name', async () => {
    setupSelects([]);
    setupInsert([{ id: 'new', declaredAt: new Date() }]);
    await submitPublicDeclaration(
      mockDb,
      { ...declarantInput, email: 'stranger@example.com', maidenName: 'Okonkwo' } as never,
      {},
    );
    const values = insertValues[0] as Record<string, unknown>;
    // The maiden name is a matching aid, not part of the tax document, so it
    // must not reach the stored wording or move the version.
    expect(values['declarationText']).not.toContain('Okonkwo');
    expect(values['wordingVersion']).toBe(GIFT_AID_WORDING_VERSION);
  });

  it('refuses to stack a second declaration on a donor who already has one', async () => {
    setupSelects([{ id: OTHER_MEMBER_ID, homeBranchId: OTHER_BRANCH_ID }], [row()]);
    await expect(
      submitPublicDeclaration(mockDb, { ...declarantInput, email: 'donor@example.com' } as never, {}),
    ).rejects.toThrow(/already in place/);
  });
});

// ── Admin ─────────────────────────────────────────────────

describe('matchDeclaration', () => {
  it('links the member without touching the declared name or address', async () => {
    setupSelects(
      [row({ memberId: null, branchId: null })],
      [{ id: OTHER_MEMBER_ID, homeBranchId: OTHER_BRANCH_ID }],
      [],
    );
    setupUpdate([row({ memberId: OTHER_MEMBER_ID })]);
    await matchDeclaration(mockDb, giftAidAdmin, DECLARATION_ID, OTHER_MEMBER_ID);

    const set = updateSets[0] as Record<string, unknown>;
    expect(set['memberId']).toBe(OTHER_MEMBER_ID);
    expect(set['branchId']).toBe(OTHER_BRANCH_ID);
    expect(set['firstName']).toBeUndefined();
    expect(set['addressLine1']).toBeUndefined();
    expect(set['postcode']).toBeUndefined();
  });

  it('refuses to re-match a declaration that already has a member', async () => {
    setupSelects([row()]);
    await expect(
      matchDeclaration(mockDb, giftAidAdmin, DECLARATION_ID, OTHER_MEMBER_ID),
    ).rejects.toThrow(/already matched/);
  });

  it('404s on an unknown member', async () => {
    setupSelects([row({ memberId: null })], []);
    await expect(
      matchDeclaration(mockDb, giftAidAdmin, DECLARATION_ID, OTHER_MEMBER_ID),
    ).rejects.toThrow(/Member/);
  });
});

describe('recordWithdrawal', () => {
  it('stores the method a cancellation arrived by', async () => {
    setupSelects([row()]);
    setupUpdate([row({ status: 'cancelled', cancelledAt: new Date(), cancellationMethod: 'letter' })]);
    await recordWithdrawal(mockDb, giftAidAdmin, DECLARATION_ID, {
      method: 'letter',
      notes: 'Letter dated 20 October',
    } as never);

    const set = updateSets[0] as Record<string, unknown>;
    expect(set['cancellationMethod']).toBe('letter');
    expect(set['cancelledById']).toBe(MEMBER_ID);
    expect(set['retentionReviewAt']).toBeInstanceOf(Date);
  });

  it('refuses a cancellation dated before the declaration', async () => {
    setupSelects([row()]);
    await expect(
      recordWithdrawal(mockDb, giftAidAdmin, DECLARATION_ID, {
        method: 'phone',
        cancelledAt: new Date('2020-01-01T00:00:00Z'),
      } as never),
    ).rejects.toThrow(/predate/);
  });

  it('refuses to cancel something already cancelled', async () => {
    setupSelects([row({ status: 'cancelled', cancelledAt: new Date() })]);
    await expect(
      recordWithdrawal(mockDb, giftAidAdmin, DECLARATION_ID, { method: 'phone' } as never),
    ).rejects.toThrow(/in force/);
  });
});

// ── Register ──────────────────────────────────────────────

/** The nth select's chain, so a test can read the argument a method got. */
function selectChain(i: number): Record<string, ReturnType<typeof vi.fn>> {
  const c = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[i]?.value;
  if (!c) throw new Error(`no select at index ${i}`);
  return c as Record<string, ReturnType<typeof vi.fn>>;
}

describe('listRegister', () => {
  const PAGE_1 = { status: 'active', page: 1, limit: 50 } as never;

  it('returns one page of the register, shaped like the export', async () => {
    setupSelects([{ declaration: row(), branchName: 'Peckham' }], [{ value: 1 }]);
    const result = await listRegister(mockDb, giftAidAdmin, PAGE_1);
    expect(result.data[0]).toMatchObject({ name: 'Ade Bolarinwa', postcode: 'SE1 2AB' });
    expect(result.meta).toEqual({ page: 1, limit: 50, total: 1, totalPages: 1 });
  });

  it('asks for one page rather than every declaration', async () => {
    setupSelects([], [{ value: 0 }]);
    await listRegister(mockDb, giftAidAdmin, { status: 'active', page: 3, limit: 20 } as never);
    expect(selectChain(0)['limit']!.mock.calls[0]![0]).toBe(20);
    expect(selectChain(0)['offset']!.mock.calls[0]![0]).toBe(40);
  });

  /**
   * An HMRC period puts `from` years in the past, so the total is the only
   * thing telling an admin the register runs past the page they can see.
   */
  it('reports the whole register total, not the page length', async () => {
    setupSelects([{ declaration: row(), branchName: 'Peckham' }], [{ value: 2140 }]);
    const result = await listRegister(mockDb, giftAidAdmin, PAGE_1);
    expect(result.meta.total).toBe(2140);
    expect(result.meta.totalPages).toBe(43);
  });

  it('returns a well-formed empty page rather than a bare array', async () => {
    setupSelects([], [{ value: 0 }]);
    const result = await listRegister(mockDb, giftAidAdmin, PAGE_1);
    expect(result.data).toEqual([]);
    expect(result.meta).toEqual({ page: 1, limit: 50, total: 0, totalPages: 0 });
  });

  it('refuses a plain member', async () => {
    await expect(listRegister(mockDb, auth(), PAGE_1)).rejects.toThrow(/Gift Aid admins/);
  });

  /**
   * Reading a page of donor names and home addresses is donor-data access
   * whether or not the whole register came down with it, and the
   * cyber-security checklist asks who accessed it by name.
   */
  it('audits a paged read, counting the rows it actually handed over', async () => {
    setupSelects(
      [
        { declaration: row(), branchName: 'Peckham' },
        { declaration: row(), branchName: 'Peckham' },
      ],
      [{ value: 2140 }],
    );
    setupInsert([{ id: 'audit-1' }]);
    await listRegister(mockDb, giftAidAdmin, PAGE_1);
    const audit = insertValues.find(
      (a): a is Record<string, unknown> =>
        typeof a === 'object' && a !== null && !Array.isArray(a) && 'action' in a,
    );
    expect(audit).toBeDefined();
    const meta = audit!['metadata'] as Record<string, unknown>;
    expect(meta['rowCount']).toBe(2);
    expect(meta['total']).toBe(2140);
    expect(meta['page']).toBe(1);
  });
});

describe('exportRegister', () => {
  it('shapes UK donors to the claim columns', async () => {
    setupSelects([{ declaration: row(), branchName: 'Peckham' }]);
    const rows = await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    expect(rows[0]).toMatchObject({
      title: 'Mr',
      name: 'Ade Bolarinwa',
      houseNameOrNumber: '12 High Street',
      postcode: 'SE1 2AB',
      overseasAddress: '',
      branchName: 'Peckham',
    });
  });

  it('carries the maiden name in its own column, leaving the claim name alone', async () => {
    setupSelects([
      { declaration: row({ maidenName: 'Okonkwo' }), branchName: 'Peckham' },
    ]);
    const rows = await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    // `name` is pasted straight into HMRC's 35-character column, so the
    // maiden name must never be folded into it.
    expect(rows[0]!.name).toBe('Ade Bolarinwa');
    expect(rows[0]!.maidenName).toBe('Okonkwo');
  });

  it('blanks the maiden name column when the donor gave none', async () => {
    setupSelects([{ declaration: row(), branchName: 'Peckham' }]);
    const rows = await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    expect(rows[0]!.maidenName).toBe('');
  });

  it('carries the bank account name in its own column, not in the claim name', async () => {
    // The declaration is made in the declared name and that is what goes to
    // HMRC. This column exists so finance can tie a payment on the statement
    // back to the right declaration, which is a different job.
    setupSelects([
      { declaration: row({ bankAccountName: 'MR A T BOLARINWA' }), branchName: 'Peckham' },
    ]);
    const rows = await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    expect(rows[0]!.name).toBe('Ade Bolarinwa');
    expect(rows[0]!.bankAccountName).toBe('MR A T BOLARINWA');
  });

  it('blanks the bank account column when the donor did not say it differs', async () => {
    // Blank means "not told", not "confirmed to match". Nothing downstream
    // may read it as the latter.
    setupSelects([{ declaration: row(), branchName: 'Peckham' }]);
    const rows = await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    expect(rows[0]!.bankAccountName).toBe('');
  });

  it('blanks the postcode for an overseas donor and gives the full address', async () => {
    setupSelects([
      {
        declaration: row({ countryCode: 'GH', postcode: null, city: 'Accra' }),
        branchName: 'Accra',
      },
    ]);
    const rows = await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    expect(rows[0]?.postcode).toBe('');
    expect(rows[0]?.overseasAddress).toContain('Accra');
  });

  it('refuses a plain member', async () => {
    await expect(
      exportRegister(mockDb, auth(), { status: 'active' } as never),
    ).rejects.toThrow(/Gift Aid admins/);
  });

  /**
   * The CSV stays whole on purpose. A truncated export is a corrupt export:
   * these rows are HMRC-facing evidence and finance reconciles against them,
   * so a page boundary in the middle of a claim schedule is worse than a
   * slow download.
   */
  it('does not window the export the CSV is built from', async () => {
    setupSelects([{ declaration: row(), branchName: 'Peckham' }]);
    await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);
    expect(selectChain(0)['limit']).not.toHaveBeenCalled();
    expect(selectChain(0)['offset']).not.toHaveBeenCalled();
  });

  // The cyber-security checklist asks, by name, "who exported or accessed
  // donor/giving data". Before this the answer was nobody knows: both
  // /register and /register.csv wrote no audit row. The register is more
  // sensitive per row than the member directory because it carries donor
  // names and HOME ADDRESSES, and it is HMRC-facing evidence besides.
  describe('audit trail', () => {
    function auditRow(): Record<string, unknown> | undefined {
      return insertValues.find(
        (a): a is Record<string, unknown> =>
          typeof a === 'object' && a !== null && !Array.isArray(a) && 'action' in a,
      );
    }

    it('records who exported the register, and how many donors it carried', async () => {
      setupSelects([
        { declaration: row(), branchName: 'Peckham' },
        { declaration: row(), branchName: 'Peckham' },
      ]);
      setupInsert([{ id: 'audit-1' }]);

      await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);

      const audit = auditRow();
      expect(audit).toBeDefined();
      expect(audit?.['action']).toBe('donor_register_exported');
      expect(audit?.['outcome']).toBe('success');
      expect(audit?.['actorMemberId']).toBe(giftAidAdmin.memberId);
      expect(audit?.['targetType']).toBe('gift_aid_register');
      const meta = audit?.['metadata'] as Record<string, unknown>;
      expect(meta['rowCount']).toBe(2);
      expect(meta['status']).toBe('active');
    });

    it('distinguishes the CSV download from the JSON read', async () => {
      setupSelects([{ declaration: row(), branchName: 'Peckham' }]);
      setupInsert([{ id: 'audit-1' }]);

      await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never, undefined, 'csv');

      expect((auditRow()?.['metadata'] as Record<string, unknown>)['format']).toBe('csv');
    });

    it('never records donor names or addresses', async () => {
      // The register's whole point is names and home addresses. Copying them
      // into the audit log would put the most sensitive rows in the system
      // into a second table with a different retention period.
      setupSelects([{ declaration: row(), branchName: 'Peckham' }]);
      setupInsert([{ id: 'audit-1' }]);

      await exportRegister(mockDb, giftAidAdmin, { status: 'active' } as never);

      const serialised = JSON.stringify(auditRow()?.['metadata']);
      expect(serialised).not.toContain('Ade');
      expect(serialised).not.toContain('Bolarinwa');
      expect(serialised).not.toContain('High Street');
      expect(serialised).not.toContain('SE1 2AB');
    });

    it('writes no audit row when the caller is refused', async () => {
      setupInsert([]);
      await expect(
        exportRegister(mockDb, auth(), { status: 'active' } as never),
      ).rejects.toThrow(/Gift Aid admins/);
      expect(auditRow()).toBeUndefined();
    });
  });
});

describe('registerToCsv', () => {
  it('writes the HMRC-shaped header row', () => {
    const csv = registerToCsv([]);
    expect(csv.split('\r\n')[0]).toBe(
      'Title,Name,Maiden or previous name,Name on bank account,House name or number,Postcode,Overseas address,Declared on,Covers donations from,Status,Cancelled on,Email,Branch',
    );
  });

  it('neutralises a cell a spreadsheet would read as a formula', () => {
    const csv = registerToCsv([
      {
        title: '',
        name: '=1+1',
        maidenName: '',
        bankAccountName: '',
        houseNameOrNumber: '12 High Street',
        postcode: 'SE1 2AB',
        overseasAddress: '',
        declaredAt: '2026-10-30',
        coversFrom: '2022-10-30',
        status: 'active',
        cancelledAt: '',
        email: 'donor@example.com',
        branchName: 'Peckham',
      },
    ]);
    expect(csv).toContain("'=1+1");
  });

  it('quotes a cell containing a comma', () => {
    const csv = registerToCsv([
      {
        title: '',
        name: 'Ade Bolarinwa',
        maidenName: '',
        bankAccountName: '',
        houseNameOrNumber: 'Flat 2, The Oaks',
        postcode: 'SE1 2AB',
        overseasAddress: '',
        declaredAt: '2026-10-30',
        coversFrom: '2022-10-30',
        status: 'active',
        cancelledAt: '',
        email: 'donor@example.com',
        branchName: 'Peckham',
      },
    ]);
    expect(csv).toContain('"Flat 2, The Oaks"');
  });
});
