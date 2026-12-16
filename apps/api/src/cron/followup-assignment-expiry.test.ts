import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runFollowupAssignmentExpiry } from './followup-assignment-expiry';
import { boundValues, referencedColumns, sqlFragments } from '../test-helpers';

function createChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  for (const m of ['update', 'set', 'where', 'returning']) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (value: unknown) => void) => resolve(result);
  return chain as Record<string, ReturnType<typeof vi.fn>>;
}

const mockDb = { update: vi.fn() } as unknown as import('@kairos/database').Database;
let chain: Record<string, ReturnType<typeof vi.fn>>;

function setup(result: unknown) {
  chain = createChain(result);
  (mockDb.update as ReturnType<typeof vi.fn>).mockReturnValue(chain);
}

beforeEach(() => {
  vi.clearAllMocks();
});

/**
 * The nightly sweep, which is housekeeping and not enforcement.
 *
 * An expired assignment confers nothing from the moment the date passes,
 * because authority is computed per request and `isLiveAssignment()` carries
 * the date check. The sweep exists for `uq_mfa_active_pair`, which is keyed on
 * `is_active`: an expired row still reading as active occupies the index and
 * would block the same pair being assigned again next campaign.
 *
 * That distinction is why none of these tests is about access.
 */
describe('runFollowupAssignmentExpiry', () => {
  it('ends the row rather than deleting it, and names the cause', async () => {
    setup([{ id: 'a-1' }, { id: 'a-2' }]);

    const count = await runFollowupAssignmentExpiry(mockDb);

    expect(count).toBe(2);
    const patch = chain['set']!.mock.calls[0]![0];
    expect(patch).toMatchObject({ isActive: false, endedReason: 'expired' });
    expect(patch.endedAt).toBeInstanceOf(Date);
  });

  it('leaves endedById null, because nobody ended these', async () => {
    setup([{ id: 'a-1' }]);

    await runFollowupAssignmentExpiry(mockDb);

    // The column answers "who did this" and the honest answer is nobody. A
    // member id here would be a lie in an audit trail, and `expired` is what
    // names the cause instead.
    expect(chain['set']!.mock.calls[0]![0].endedById).toBeNull();
  });

  it('says out loud that it only touches rows carrying a date', async () => {
    setup([]);

    await runFollowupAssignmentExpiry(mockDb);

    const where = chain['where']!.mock.calls[0]![0];
    const cols = referencedColumns(where);
    expect(cols).toContain('is_active');
    expect(cols).toContain('expires_at');
    // The arm is redundant and this test does not pretend otherwise: measured
    // against Postgres 15, dropping it changes neither the rows matched nor the
    // query plan, because `NULL <= now()` is unknown and the planner already
    // infers non-null. What it asserts is that the intent stays written down,
    // so somebody asking "are standing assignments safe from this?" can read
    // the answer instead of deriving it. Remove the arm and this expectation
    // should go with it, rather than the arm being restored to satisfy it.
    expect(sqlFragments(where).join(' ')).toContain('is not null');
  });

  it('closes a row expiring exactly now rather than leaving it for tomorrow', async () => {
    setup([]);
    const before = Date.now();

    await runFollowupAssignmentExpiry(mockDb);

    // It already confers nothing, since `isLiveAssignment` admits only an
    // expiry strictly ahead of the clock. Leaving it would be a row that grants
    // nothing and still blocks the index.
    const bound = boundValues(chain['where']!.mock.calls[0]![0]).filter(
      (v): v is Date => v instanceof Date,
    );
    expect(bound).toHaveLength(1);
    expect(bound[0]!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('sweeps dates that have PASSED, not dates still ahead', async () => {
    setup([]);

    await runFollowupAssignmentExpiry(mockDb);

    // One character from the worst failure available here: with the comparison
    // the other way round, the sweep closes every future-dated campaign
    // assignment the same night it is set up, and the assigner finds two
    // hundred people quietly unassigned in the morning. Asserted on the
    // fragments because neither the columns nor the bound date can show which
    // way a comparison points.
    const frags = sqlFragments(chain['where']!.mock.calls[0]![0]).join('');
    expect(frags).toContain(' <= ');
    expect(frags).not.toContain(' >= ');
  });

  it('reports nothing to do as zero rather than throwing', async () => {
    setup([]);

    // A missed or failed run costs a freed index slot and no access at all,
    // which is why this returns a count for the cron to log.
    await expect(runFollowupAssignmentExpiry(mockDb)).resolves.toBe(0);
  });
});
