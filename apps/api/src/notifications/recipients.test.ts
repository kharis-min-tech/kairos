import { describe, it, expect, vi, beforeEach } from 'vitest';

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectCallIndex: number;

const mockDb = {
  select: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    return createChain(r);
  });
}

import {
  resolveBranchAuthority,
  resolveBranchSystemAdmins,
  resolveFellowshipLeaders,
  resolveDepartmentLeads,
  resolveMainPastor,
  resolveSafeguardingLeads,
} from './recipients';
import { boundValues } from '../test-helpers';

const branchId = 'aaaa0000-0000-0000-0000-000000000001';
const fellowshipId = 'bbbb0000-0000-0000-0000-000000000002';
const branchDeptId = 'cccc0000-0000-0000-0000-000000000003';

beforeEach(() => {
  selectCallIndex = 0;
});

describe('resolveBranchAuthority', () => {
  it('returns deduped member ids holding BranchAdmin / BranchDataAdmin in the branch', async () => {
    setupSelectSequence([
      { memberId: 'm1' },
      { memberId: 'm2' },
      { memberId: 'm1' }, // duplicate from a different grant
    ]);
    const result = await resolveBranchAuthority(mockDb, branchId);
    expect(new Set(result)).toEqual(new Set(['m1', 'm2']));
  });

  it('returns empty array when no grant rows match', async () => {
    setupSelectSequence([]);
    const result = await resolveBranchAuthority(mockDb, branchId);
    expect(result).toEqual([]);
  });
});

describe('resolveFellowshipLeaders', () => {
  it('returns leader + co-leader member ids', async () => {
    setupSelectSequence([{ leaderId: 'lead-id', coLeaderId: 'colead-id' }]);
    const result = await resolveFellowshipLeaders(mockDb, fellowshipId);
    expect(result).toEqual(['lead-id', 'colead-id']);
  });

  it('skips null leader fields', async () => {
    setupSelectSequence([{ leaderId: 'lead-id', coLeaderId: null }]);
    const result = await resolveFellowshipLeaders(mockDb, fellowshipId);
    expect(result).toEqual(['lead-id']);
  });

  it('returns empty when fellowship not found', async () => {
    setupSelectSequence([]);
    const result = await resolveFellowshipLeaders(mockDb, fellowshipId);
    expect(result).toEqual([]);
  });
});

describe('resolveDepartmentLeads', () => {
  it('returns lead + deputy', async () => {
    setupSelectSequence([{ leadMemberId: 'lead-id', deputyMemberId: 'deputy-id' }]);
    const result = await resolveDepartmentLeads(mockDb, branchDeptId);
    expect(result).toEqual(['lead-id', 'deputy-id']);
  });
});

describe('resolveSafeguardingLeads', () => {
  it('returns deduped SG-Lead member ids for the branch', async () => {
    setupSelectSequence([{ memberId: 'sg1' }, { memberId: 'sg2' }, { memberId: 'sg1' }]);
    const result = await resolveSafeguardingLeads(mockDb, branchId);
    expect(new Set(result)).toEqual(new Set(['sg1', 'sg2']));
  });
});

// ── The safeguarding recipient split ───────────────────────
//
// `resolveBranchAuthority` unions Branch System Admin and Branch Data Admin,
// which is right for most events and wrong for a safeguarding one. These two
// resolvers exist so the aged-out-child alert can name its recipients instead
// of borrowing a list built for a different question.
//
// The assertions read the values Drizzle BINDS rather than generated SQL,
// because the doubles here never build real SQL. That is the only artefact
// that proves a role name is in the predicate.

describe('resolveBranchSystemAdmins', () => {
  /** Capture what the one `where(...)` of the call was handed. */
  function capturedWhere() {
    // The LAST select, not the first: `mockDb.select` is module-level here and
    // accumulates across every test in the file, so `results[0]` belongs to
    // whichever test ran first and happens to bind both role names.
    const calls = (mockDb.select as ReturnType<typeof vi.fn>).mock.results;
    const chain = calls[calls.length - 1]?.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    return boundValues(chain['where']?.mock.calls[0]?.[0]);
  }

  it('asks for Branch System Admin and not Branch Data Admin', async () => {
    // The whole point of the resolver. A Data Admin holds `branch:write` and
    // deliberately not `safeguarding:read`, so emailing it about a child
    // ageing out tells someone who cannot then look the case up.
    setupSelectSequence([{ memberId: 'bsa-1' }]);
    await resolveBranchSystemAdmins(mockDb, branchId);
    const bound = capturedWhere();
    expect(bound).toContain('Branch System Admin');
    expect(bound).not.toContain('Branch Data Admin');
    expect(bound).toContain(branchId);
  });

  it('dedupes a member holding the role through two rows', async () => {
    setupSelectSequence([{ memberId: 'bsa-1' }, { memberId: 'bsa-1' }]);
    expect(await resolveBranchSystemAdmins(mockDb, branchId)).toEqual(['bsa-1']);
  });

  it('returns empty when the branch has no system admin', async () => {
    setupSelectSequence([]);
    expect(await resolveBranchSystemAdmins(mockDb, branchId)).toEqual([]);
  });
});

describe('resolveMainPastor', () => {
  it('reads the current Main Pastor row for the branch', async () => {
    setupSelectSequence([{ memberId: 'pastor-1' }]);
    const result = await resolveMainPastor(mockDb, branchId);
    expect(result).toEqual(['pastor-1']);
    const calls = (mockDb.select as ReturnType<typeof vi.fn>).mock.results;
    const chain = calls[calls.length - 1]?.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    const bound = boundValues(chain['where']?.mock.calls[0]?.[0]);
    // `isCurrent` matters: a previous pastor still has a row.
    expect(bound).toContain('Main Pastor');
    expect(bound).toContain(branchId);
    expect(bound).toContain(true);
  });

  it('returns empty during a handover with no current pastor', async () => {
    // A real state, not an error. Callers union this with other resolvers.
    setupSelectSequence([]);
    expect(await resolveMainPastor(mockDb, branchId)).toEqual([]);
  });

  it('returns both when a branch has two current rows mid-handover', async () => {
    setupSelectSequence([{ memberId: 'outgoing' }, { memberId: 'incoming' }]);
    expect(new Set(await resolveMainPastor(mockDb, branchId))).toEqual(
      new Set(['outgoing', 'incoming']),
    );
  });
});
