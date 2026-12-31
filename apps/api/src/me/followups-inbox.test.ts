import { describe, it, expect, vi, beforeEach } from 'vitest';
import { boundValues, referencedColumns, testAuth } from '../test-helpers';
import { listMyFollowups } from './service';

/**
 * The assigned-member half of `/api/me/followups`.
 *
 * Separate from `router.test.ts` because the router suite's chain mock ignores
 * WHERE entirely, so "this query narrows to the caller" cannot be expressed
 * there as a result. Two mutations proved it: dropping the `assignedToId`
 * filter and dropping the `isActive` filter both left the router suite green.
 * The condition object is the only artefact that can tell those apart.
 */

function createChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  for (const m of [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'groupBy',
  ]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

const mockDb = { select: vi.fn() } as unknown as import('@kairos/database').Database;

let chains: Array<Record<string, ReturnType<typeof vi.fn>>>;

/**
 * Every query in `listMyFollowups` gets the same row back, as the router suite
 * does: the point here is which CONDITIONS each one built, not what it
 * returned.
 */
function setupSelects(row: unknown) {
  chains = [];
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const chain = createChain([row]) as Record<string, ReturnType<typeof vi.fn>>;
    chains.push(chain);
    return chain;
  });
}

/** The assignment query is the one that touches `member_followup_assignments`. */
function assignmentWhere() {
  for (const chain of chains) {
    const call = chain['where']!.mock.calls[0];
    if (!call) continue;
    if (referencedColumns(call[0]).includes('assigned_to_id')) return call[0];
  }
  throw new Error('no query referenced member_followup_assignments.assigned_to_id');
}

const memberId = '550e8400-0000-0000-0000-000000000001';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('listMyFollowups: people assigned to me', () => {
  const row = {
    id: 'a1',
    memberId: 'grace-1',
    firstName: 'Grace',
    lastName: 'Mensah',
    photoUrl: null,
    phone: '07700 900123',
    email: 'grace@example.org',
    contextKind: 'branch',
    fellowshipName: null,
    departmentName: null,
    assignedAt: new Date('2026-09-18T09:00:00.000Z'),
    createdAt: new Date('2026-09-18T09:00:00.000Z'),
    contactedAt: new Date('2026-09-18T09:00:00.000Z'),
    lastContactedAt: null,
    nextFollowUpDate: '2026-09-30',
    status: 'Following Up',
  };

  it('narrows to the caller, not the branch', async () => {
    setupSelects(row);

    await listMyFollowups(mockDb, testAuth({ memberId }));

    // Personal scope, like the souls beside it. Without this the inbox would
    // hand every assignee the whole branch's assignments, which is the exact
    // shape of the `listDueFollowups` problem the assignment model exists to
    // fix.
    expect(boundValues(assignmentWhere())).toContain(memberId);
  });

  it('shows active assignments only', async () => {
    setupSelects(row);

    await listMyFollowups(mockDb, testAuth({ memberId }));

    // An assignment is ended, never deleted, so without this filter somebody
    // handed over to a fellowship last March is still in the inbox.
    expect(referencedColumns(assignmentWhere())).toContain('is_active');
  });

  it('reports who holds somebody never contacted', async () => {
    setupSelects({ ...row, lastContactedAt: null });

    const items = await listMyFollowups(mockDb, testAuth({ memberId }));
    const assigned = items.filter((i) => i.kind === 'assigned_member');

    // Produced by the ASSIGNMENT, not by a follow-up row: somebody nobody has
    // rung yet is exactly who the queue exists for.
    expect(assigned.length).toBeGreaterThan(0);
    expect(assigned[0]).toMatchObject({ subjectName: 'Grace Mensah', lastContactedAt: null });
  });
});
