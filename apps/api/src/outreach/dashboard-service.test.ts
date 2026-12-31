import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { AuthContext } from '@kairos/types';
import {
  calculateSoulRAGStatus,
  calculateFollowUpRAGStatus,
  soulRagCondition,
  followUpRagCondition,
  getSoulsWithRAGStatus,
  getFollowUpsWithRAGStatus,
  DASHBOARD_MAX_PAGE_LIMIT,
} from './dashboard-service';
import { TEST_IDS } from '../test-helpers';

describe('calculateSoulRAGStatus', () => {
  describe('no follow-up needed statuses', () => {
    it.each(['Converted', 'Not Interested', 'Lost Contact'])(
      'returns GREEN for %s status regardless of follow-up state',
      (status) => {
        const result = calculateSoulRAGStatus(status, null, false);
        expect(result.ragStatus).toBe('GREEN');
        expect(result.ragReason).toBe('No follow-up needed');
      },
    );

    it('returns GREEN for Converted even when follow-up exists and is stale', () => {
      const result = calculateSoulRAGStatus('Converted', 30, true);
      expect(result.ragStatus).toBe('GREEN');
    });
  });

  describe('no follow-up logged yet', () => {
    it('returns RED when hasFollowUp is false', () => {
      const result = calculateSoulRAGStatus('New', null, false);
      expect(result.ragStatus).toBe('RED');
      expect(result.ragReason).toBe('No follow-up logged yet');
    });

    it('returns RED when daysSinceLastFollowUp is null even if hasFollowUp is true', () => {
      const result = calculateSoulRAGStatus('Following Up', null, true);
      expect(result.ragStatus).toBe('RED');
      expect(result.ragReason).toBe('No follow-up logged yet');
    });
  });

  describe('New / Following Up status thresholds', () => {
    it.each(['New', 'Following Up'])('returns GREEN for %s when contacted < 2 days ago', (status) => {
      const result = calculateSoulRAGStatus(status, 1, true);
      expect(result.ragStatus).toBe('GREEN');
      expect(result.ragReason).toBe('Recent contact');
    });

    it.each(['New', 'Following Up'])('returns AMBER for %s at exactly 2 days', (status) => {
      const result = calculateSoulRAGStatus(status, 2, true);
      expect(result.ragStatus).toBe('AMBER');
      expect(result.ragReason).toBe('2 days since last contact');
    });

    it.each(['New', 'Following Up'])('returns RED for %s at >= 3 days', (status) => {
      const result = calculateSoulRAGStatus(status, 3, true);
      expect(result.ragStatus).toBe('RED');
      expect(result.ragReason).toBe('3 days since last contact');

      const olderResult = calculateSoulRAGStatus(status, 10, true);
      expect(olderResult.ragStatus).toBe('RED');
      expect(olderResult.ragReason).toBe('10 days since last contact');
    });
  });

  describe('Interested status thresholds', () => {
    it('returns GREEN when contacted < 3 days ago', () => {
      expect(calculateSoulRAGStatus('Interested', 0, true).ragStatus).toBe('GREEN');
      expect(calculateSoulRAGStatus('Interested', 2, true).ragStatus).toBe('GREEN');
    });

    it('returns AMBER between 3 and 4 days', () => {
      expect(calculateSoulRAGStatus('Interested', 3, true).ragStatus).toBe('AMBER');
      expect(calculateSoulRAGStatus('Interested', 4, true).ragStatus).toBe('AMBER');
    });

    it('returns RED at >= 5 days', () => {
      const result = calculateSoulRAGStatus('Interested', 5, true);
      expect(result.ragStatus).toBe('RED');
      expect(result.ragReason).toBe('5 days since last contact');
    });
  });

  describe('unknown status fallback', () => {
    it('returns GREEN with on-track reason for unrecognized statuses', () => {
      const result = calculateSoulRAGStatus('Unknown', 1, true);
      expect(result.ragStatus).toBe('GREEN');
      expect(result.ragReason).toBe('On track');
    });
  });
});

describe('calculateFollowUpRAGStatus', () => {
  it.each(['Wrong Number', 'Declined'])('returns RED for %s', (status) => {
    const result = calculateFollowUpRAGStatus(status);
    expect(result.ragStatus).toBe('RED');
    expect(result.ragReason).toBe(status);
  });

  it.each(['No Answer', 'Busy'])('returns AMBER for %s', (status) => {
    const result = calculateFollowUpRAGStatus(status);
    expect(result.ragStatus).toBe('AMBER');
    expect(result.ragReason).toBe(status);
  });

  it.each(['Successful', 'Scheduled', 'Completed'])('returns GREEN for %s', (status) => {
    const result = calculateFollowUpRAGStatus(status);
    expect(result.ragStatus).toBe('GREEN');
    expect(result.ragReason).toBe(status);
  });

  it('returns AMBER with unknown reason for unrecognized status values', () => {
    const result = calculateFollowUpRAGStatus('SomethingElse');
    expect(result.ragStatus).toBe('AMBER');
    expect(result.ragReason).toBe('Unknown status');
  });
});

// ---------------------------------------------------------------------------
// The SQL side of the same two rules.
//
// `getSoulsWithRAGStatus` used to run with no LIMIT, pull every soul in reach,
// and filter by colour in JS. The filter now runs in SQL so paging is honest,
// which means the rule exists twice: once as `calculateSoulRAGStatus` for the
// reason string, once as `soulRagCondition` for the WHERE clause. These tests
// pin that the SQL reads the same thresholds and that the three colours
// partition the rows.
// ---------------------------------------------------------------------------

function render(condition: SQL) {
  return new PgDialect().sqlToQuery(condition);
}

/**
 * Placeholders are numbered per render, so two separately rendered fragments
 * never match as strings. Strip the numbers to compare shape.
 */
function shape(condition: SQL): string {
  return render(condition).sql.replace(/\$\d+/g, '$?');
}

describe('soulRagCondition', () => {
  const settled = ['Converted', 'Not Interested', 'Lost Contact'];

  it('excludes the settled statuses from RED and AMBER', () => {
    for (const colour of ['RED', 'AMBER'] as const) {
      const { sql: text, params } = render(soulRagCondition(colour));
      expect(text).toContain('not in');
      for (const status of settled) expect(params).toContain(status);
    }
  });

  it('binds the same day thresholds the calculator uses', () => {
    // New and Following Up: amber at 2, red at 3. Interested: amber at 3, red at 5.
    const red = render(soulRagCondition('RED'));
    expect(red.params).toEqual(expect.arrayContaining(['New', 'Following Up', 'Interested']));
    expect(red.params).toEqual(expect.arrayContaining([3, 5]));

    const amber = render(soulRagCondition('AMBER'));
    // AMBER needs both bounds: at least amber, and not yet red.
    expect(amber.params).toEqual(expect.arrayContaining([2, 3, 5]));
  });

  it('treats never-contacted souls as RED, and only in RED', () => {
    // `not EXISTS (... follow_ups ...)`: the 'No follow-up logged yet' case.
    expect(render(soulRagCondition('RED')).sql).toContain('not EXISTS');
    const amber = render(soulRagCondition('AMBER')).sql;
    expect(amber).toContain('EXISTS');
    expect(amber).not.toContain('not EXISTS');
  });

  it('defines GREEN as neither RED nor AMBER, so the colours partition', () => {
    const green = shape(soulRagCondition('GREEN'));

    // Both other colours appear verbatim inside GREEN's negation, so a row
    // can never be none of the three or more than one of them.
    expect(green).toContain(shape(soulRagCondition('RED')));
    expect(green).toContain(shape(soulRagCondition('AMBER')));
    expect(green.startsWith('not (')).toBe(true);
  });
});

describe('followUpRagCondition', () => {
  it('matches RED and GREEN on their own contact statuses', () => {
    const red = render(followUpRagCondition('RED'));
    expect(red.sql).toContain(' in ');
    expect(red.params).toEqual(['Wrong Number', 'Declined']);

    const green = render(followUpRagCondition('GREEN'));
    expect(green.params).toEqual(['Successful', 'Scheduled', 'Completed']);
  });

  it('gives AMBER everything the other two colours do not claim', () => {
    // The calculator falls back to AMBER for an unrecognised status, so the
    // SQL has to be the complement rather than an IN list of two.
    const amber = render(followUpRagCondition('AMBER'));
    expect(amber.sql).toContain('not in');
    expect(amber.params).toEqual([
      'Wrong Number',
      'Declined',
      'Successful',
      'Scheduled',
      'Completed',
    ]);
    expect(amber.params).not.toContain('No Answer');
  });
});

// ---------------------------------------------------------------------------
// The paging itself.
//
// `getSoulsWithRAGStatus` ran with no LIMIT at all and sliced in JS;
// `getFollowUpsWithRAGStatus` took a hard first 1000 rows and sliced those, so
// its `meta.total` was a lie past 1000. Both now page in SQL and count in SQL.
// ---------------------------------------------------------------------------

interface Recorded {
  where?: unknown;
  limit?: number;
  offset?: number;
}

/** A Drizzle builder double that records the clauses it is given. */
function queryChain(result: unknown[]) {
  const recorded: Recorded = {};
  const node: Record<string, unknown> = {};
  const self = () => node;
  Object.assign(node, {
    from: self,
    leftJoin: self,
    innerJoin: self,
    orderBy: self,
    where: (w: unknown) => {
      recorded.where = w;
      return node;
    },
    limit: (n: number) => {
      recorded.limit = n;
      return node;
    },
    offset: (n: number) => {
      recorded.offset = n;
      return node;
    },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(resolve(result)),
  });
  return { node, recorded };
}

function mockDbWith(rows: unknown[], total: number) {
  const page = queryChain(rows);
  const countChain = queryChain([{ value: total }]);
  const db = {
    select: vi.fn((fields?: Record<string, unknown>) =>
      fields && 'value' in fields ? countChain.node : page.node,
    ),
  };
  return { db: db as never, page: page.recorded, count: countChain.recorded };
}

const soulRow = {
  id: TEST_IDS.memberId,
  firstName: 'Grace',
  lastName: 'Okafor',
  phone: null,
  email: null,
  status: 'New',
  assignedMemberId: null,
  assignedMemberName: null,
  assignedMemberBranchName: null,
  outreachName: null,
  branchId: TEST_IDS.branchId,
  assignedMemberBranchId: null,
  lastFollowUpDate: null,
  daysSinceLastFollowUp: null,
  hasFollowUp: false,
  createdAt: new Date('2026-01-05T00:00:00.000Z'),
};

describe('getSoulsWithRAGStatus', () => {
  let adminAuth: AuthContext;

  beforeEach(() => {
    adminAuth = {
      memberId: TEST_IDS.adminId,
      email: 'admin@kairos.local',
      systemRole: 'admin',
      activeRole: 'admin',
      branchId: TEST_IDS.branchId,
      homeBranchId: TEST_IDS.branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      grants: [],
    };
  });

  it('asks the database for one page and counts the rest in SQL', async () => {
    const { db, page } = mockDbWith([soulRow, soulRow], 250);

    const result = await getSoulsWithRAGStatus(db, adminAuth, { page: 1, limit: 50 });

    expect(page.limit).toBe(50);
    expect(page.offset).toBe(0);
    expect(result.data).toHaveLength(2);
    // The total is the count query's answer, not the length of the page.
    expect(result.meta).toEqual({ page: 1, limit: 50, total: 250, totalPages: 5 });
  });

  it('offsets by page', async () => {
    const { db, page } = mockDbWith([], 250);

    await getSoulsWithRAGStatus(db, adminAuth, { page: 3, limit: 20 });

    expect(page.limit).toBe(20);
    expect(page.offset).toBe(40);
  });

  it('refuses to fetch more than the ceiling even when asked', async () => {
    const { db, page } = mockDbWith([], 0);

    const result = await getSoulsWithRAGStatus(db, adminAuth, { page: 1, limit: 1_000_000 });

    expect(page.limit).toBe(DASHBOARD_MAX_PAGE_LIMIT);
    expect(result.meta.limit).toBe(DASHBOARD_MAX_PAGE_LIMIT);
  });

  it('sends the colour filter to the database instead of filtering the page', async () => {
    // This row computes to RED (status New, never contacted). It is returned
    // for a GREEN request because choosing the rows is the query's job now;
    // a JS filter here would be filtering an already-paged result.
    const { db, page } = mockDbWith([soulRow], 1);

    const result = await getSoulsWithRAGStatus(db, adminAuth, { ragStatus: 'GREEN' });

    expect(shape(page.where as SQL)).toContain(shape(soulRagCondition('GREEN')));
    expect(result.data).toHaveLength(1);
    expect(result.data[0]!.ragStatus).toBe('RED');
  });

  it('sends the status filter to the database too', async () => {
    const { db, page } = mockDbWith([], 0);

    await getSoulsWithRAGStatus(db, adminAuth, { status: 'Interested' });

    expect(render(page.where as SQL).params).toContain('Interested');
  });

  it('applies the same filter to the page and to the count', async () => {
    const { db, page, count } = mockDbWith([], 0);

    await getSoulsWithRAGStatus(db, adminAuth, { ragStatus: 'RED', status: 'New' });

    // A count over a different predicate is the classic way `meta.total`
    // starts disagreeing with the rows on screen.
    expect(shape(count.where as SQL)).toEqual(shape(page.where as SQL));
  });
});

describe('getFollowUpsWithRAGStatus', () => {
  let adminAuth: AuthContext;

  beforeEach(() => {
    adminAuth = {
      memberId: TEST_IDS.adminId,
      email: 'admin@kairos.local',
      systemRole: 'admin',
      activeRole: 'admin',
      branchId: TEST_IDS.branchId,
      homeBranchId: TEST_IDS.branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      grants: [],
    };
  });

  const followUpRow = {
    id: TEST_IDS.memberId,
    soulId: TEST_IDS.memberId,
    soulFirstName: 'Grace',
    soulLastName: 'Okafor',
    contactStatus: 'Successful',
    contactMethod: 'Phone',
    followUpDate: new Date('2026-02-01T00:00:00.000Z'),
    memberName: 'Esther A',
    branchId: TEST_IDS.branchId,
    assignedMemberBranchId: null,
  };

  it('reports a total past 1000 rather than capping at the old hard limit', async () => {
    const { db, page } = mockDbWith([followUpRow], 4213);

    const result = await getFollowUpsWithRAGStatus(db, adminAuth, { page: 1, limit: 50 });

    expect(page.limit).toBe(50);
    expect(page.offset).toBe(0);
    expect(result.meta.total).toBe(4213);
    expect(result.meta.totalPages).toBe(85);
  });

  it('sends the colour filter to the database', async () => {
    const { db, page, count } = mockDbWith([], 0);

    await getFollowUpsWithRAGStatus(db, adminAuth, { ragStatus: 'AMBER' });

    expect(shape(page.where as SQL)).toContain(shape(followUpRagCondition('AMBER')));
    expect(shape(count.where as SQL)).toEqual(shape(page.where as SQL));
  });

  it('clamps the page size to the ceiling', async () => {
    const { db, page } = mockDbWith([], 0);

    await getFollowUpsWithRAGStatus(db, adminAuth, { limit: 5000 });

    expect(page.limit).toBe(DASHBOARD_MAX_PAGE_LIMIT);
  });
});
