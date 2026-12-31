import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationEventType } from '@kairos/types';

/**
 * The daily lifecycle cron had no test file at all, which is how its one
 * safeguarding-adjacent notification kept a recipient list that contradicted
 * the permission model: it emailed every Branch Data Admin a message naming a
 * child and telling the reader to review it with the Safeguarding Lead, while
 * `safeguarding:read` was deliberately taken away from that role.
 *
 * These tests drive the two transitions through mocked resolvers and assert on
 * the recipient set, because that set is the whole of the change and the only
 * part a reader cannot verify by looking at one file.
 */

vi.mock('../notifications/service', () => ({ dispatchNotification: vi.fn() }));
vi.mock('../notifications/recipients', () => ({
  resolveBranchAuthority: vi.fn(async () => ['data-admin-1', 'sys-admin-1']),
  resolveBranchSystemAdmins: vi.fn(async () => ['sys-admin-1']),
  resolveSafeguardingLeads: vi.fn(async () => ['sg-lead-1']),
  resolveMainPastor: vi.fn(async () => ['pastor-1']),
}));

const { dispatchNotification } = await import('../notifications/service');
const recipients = await import('../notifications/recipients');
const { runAgingOutTransition, runVisitorPromotion } = await import('./lifecycle');

const CHILD = 'cccc0000-0000-0000-0000-00000000000c';
const BRANCH = 'bbbb0000-0000-0000-0000-00000000000b';

/**
 * The cron runs one UPDATE ... RETURNING, then one SELECT to load names for
 * the message. Both are driven here; nothing else touches the db.
 */
function makeDb(updated: Array<{ id: string }>, detail: unknown[]) {
  const update = {
    set: vi.fn(() => update),
    where: vi.fn(() => update),
    returning: vi.fn(async () => updated),
  };
  const select = {
    from: vi.fn(() => select),
    innerJoin: vi.fn(() => select),
    where: vi.fn(async () => detail),
  };
  return {
    update: vi.fn(() => update),
    select: vi.fn(() => select),
  } as unknown as import('@kairos/database').Database;
}

const childRow = {
  id: CHILD,
  firstName: 'Grace',
  lastName: 'Adeyemi',
  branchId: BRANCH,
  branchName: 'Bristol',
};

function dispatched() {
  const call = vi.mocked(dispatchNotification).mock.calls[0];
  return call?.[1] as { eventType: string; recipientMemberIds: string[] };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(recipients.resolveBranchAuthority).mockResolvedValue(['data-admin-1', 'sys-admin-1']);
  vi.mocked(recipients.resolveBranchSystemAdmins).mockResolvedValue(['sys-admin-1']);
  vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['sg-lead-1']);
  vi.mocked(recipients.resolveMainPastor).mockResolvedValue(['pastor-1']);
});

describe('a child ageing out: who is told', () => {
  it('tells the system admin, the safeguarding lead and the main pastor', async () => {
    const db = makeDb([{ id: CHILD }], [childRow]);
    await runAgingOutTransition(db);

    const sent = dispatched();
    expect(sent.eventType).toBe(NotificationEventType.LifecycleChildAgedOut);
    expect(new Set(sent.recipientMemberIds)).toEqual(
      new Set(['sys-admin-1', 'sg-lead-1', 'pastor-1']),
    );
  });

  it('does not tell the Branch Data Admin', async () => {
    // The load-bearing assertion. It is written against the resolver rather
    // than only against the id, because the leak was structural: the list came
    // from `resolveBranchAuthority`, which unions Data Admin in by design and
    // is correct everywhere else it is used.
    const db = makeDb([{ id: CHILD }], [childRow]);
    await runAgingOutTransition(db);

    expect(recipients.resolveBranchAuthority).not.toHaveBeenCalled();
    expect(dispatched().recipientMemberIds).not.toContain('data-admin-1');
  });

  it('still tells the others when the branch has no safeguarding lead', async () => {
    // The gap this notification exists to cover. A branch with no Lead is
    // exactly the branch where the pastor needs to hear about it.
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue([]);
    const db = makeDb([{ id: CHILD }], [childRow]);
    await runAgingOutTransition(db);

    expect(new Set(dispatched().recipientMemberIds)).toEqual(
      new Set(['sys-admin-1', 'pastor-1']),
    );
  });

  it('dedupes a pastor who also holds the system admin grant', async () => {
    vi.mocked(recipients.resolveMainPastor).mockResolvedValue(['sys-admin-1']);
    const db = makeDb([{ id: CHILD }], [childRow]);
    await runAgingOutTransition(db);

    expect(dispatched().recipientMemberIds).toEqual(['sys-admin-1', 'sg-lead-1']);
  });

  it('sends nothing when no child aged out today', async () => {
    const db = makeDb([], []);
    await expect(runAgingOutTransition(db)).resolves.toBe(0);
    expect(dispatchNotification).not.toHaveBeenCalled();
  });

  it('names the child and the branch in the payload, for the in-app record', async () => {
    const db = makeDb([{ id: CHILD }], [childRow]);
    await runAgingOutTransition(db);
    const call = vi.mocked(dispatchNotification).mock.calls[0]?.[1] as {
      payload: Record<string, unknown>;
      branchId: string;
      subjectId: string;
    };
    expect(call.payload['childName']).toBe('Grace Adeyemi');
    expect(call.payload['branchName']).toBe('Bristol');
    expect(call.branchId).toBe(BRANCH);
    expect(call.subjectId).toBe(CHILD);
  });
});

describe('a visitor being promoted: who is told', () => {
  it('keeps the full branch authority, Data Admin included', async () => {
    // Unchanged on purpose. "A visitor became an attendee" is branch
    // administration, which is what a Data Admin is for, and nothing about it
    // is special-category data.
    const db = makeDb([{ id: 'v-1' }], [{ ...childRow, id: 'v-1', firstName: 'Sam' }]);
    await runVisitorPromotion(db);

    expect(recipients.resolveBranchAuthority).toHaveBeenCalledWith(db, BRANCH);
    expect(dispatched().recipientMemberIds).toContain('data-admin-1');
  });
});
