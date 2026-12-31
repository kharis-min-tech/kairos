import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./service', () => ({ dispatchNotification: vi.fn() }));
vi.mock('./recipients', () => ({
  resolveBranchSystemAdmins: vi.fn(async () => []),
  resolveMainPastor: vi.fn(async () => []),
  resolveSafeguardingLeads: vi.fn(async () => []),
  resolveSafeguardingHead: vi.fn(async () => []),
  resolveBranchAuthority: vi.fn(async () => []),
}));

import { dispatchConcernsRaised } from './concerns';
import { dispatchNotification } from './service';
import * as recipients from './recipients';
import type { Database } from '@kairos/database';

const branchId = 'aaaa0000-0000-0000-0000-000000000001';
const followupId = 'ffff0000-0000-0000-0000-000000000009';

/** One select chain returning the branch row. */
function makeDb(branchRow: unknown[] = [{ branchName: 'Bristol' }]) {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'limit']) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(branchRow);
  return { select: vi.fn(() => chain) } as unknown as Database;
}

function dispatched() {
  return (dispatchNotification as ReturnType<typeof vi.fn>).mock.calls.map(
    (c) => c[1] as { eventType: string; recipientMemberIds: string[]; payload: Record<string, unknown> },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(recipients.resolveBranchSystemAdmins).mockResolvedValue([]);
  vi.mocked(recipients.resolveMainPastor).mockResolvedValue([]);
  vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue([]);
  vi.mocked(recipients.resolveSafeguardingHead).mockResolvedValue([]);
});

describe('dispatchConcernsRaised — who is told', () => {
  it('tells the Branch System Admin and the Main Pastor about a welfare concern', async () => {
    vi.mocked(recipients.resolveBranchSystemAdmins).mockResolvedValue(['bsa-1']);
    vi.mocked(recipients.resolveMainPastor).mockResolvedValue(['pastor-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: true,
      safeguarding: false,
    });

    const calls = dispatched();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.eventType).toBe('concerns.welfare_raised');
    expect(new Set(calls[0]!.recipientMemberIds)).toEqual(new Set(['bsa-1', 'pastor-1']));
  });

  it('tells the Safeguarding Lead, the Main Pastor and the church Head about a safeguarding concern', async () => {
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);
    vi.mocked(recipients.resolveMainPastor).mockResolvedValue(['pastor-1']);
    vi.mocked(recipients.resolveSafeguardingHead).mockResolvedValue(['head-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    const calls = dispatched();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.eventType).toBe('concerns.safeguarding_raised');
    expect(new Set(calls[0]!.recipientMemberIds)).toEqual(
      new Set(['lead-1', 'pastor-1', 'head-1']),
    );
  });

  it('does not tell the Branch System Admin about a safeguarding concern', async () => {
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    // `welfare:read` goes to BranchAdmin; `safeguarding:read` does not. A
    // notification must not reach past the capability that can open it.
    expect(recipients.resolveBranchSystemAdmins).not.toHaveBeenCalled();
    expect(recipients.resolveBranchAuthority).not.toHaveBeenCalled();
  });

  it('does not tell the church Safeguarding Head about a welfare concern', async () => {
    vi.mocked(recipients.resolveBranchSystemAdmins).mockResolvedValue(['bsa-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: true,
      safeguarding: false,
    });

    // The Head's remit is safeguarding escalation, church-wide. Welfare is
    // branch administration and stays in the branch.
    expect(recipients.resolveSafeguardingHead).not.toHaveBeenCalled();
  });

  it('asks for the Head without a branch', async () => {
    vi.mocked(recipients.resolveSafeguardingHead).mockResolvedValue(['head-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    // One argument. A branch id here would pin a church grant to one branch.
    const call = vi.mocked(recipients.resolveSafeguardingHead).mock.calls[0]!;
    expect(call).toHaveLength(1);
  });

  it('sends both when a follow-up carries both flags', async () => {
    vi.mocked(recipients.resolveBranchSystemAdmins).mockResolvedValue(['bsa-1']);
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: true,
      safeguarding: true,
    });

    // Two events, not one combined. The recipient sets differ, so collapsing
    // would either over-tell or under-tell somebody.
    const types = dispatched().map((c) => c.eventType);
    expect(types).toEqual(['concerns.welfare_raised', 'concerns.safeguarding_raised']);
  });

  it('sends nothing when neither flag is set', async () => {
    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: false,
    });
    expect(dispatchNotification).not.toHaveBeenCalled();
  });

  it('still sends when the branch has no Safeguarding Lead', async () => {
    vi.mocked(recipients.resolveMainPastor).mockResolvedValue(['pastor-1']);
    vi.mocked(recipients.resolveSafeguardingHead).mockResolvedValue(['head-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    // The branch with no Lead is exactly the branch where the Pastor and the
    // Head most need to hear. The dispatcher logs a warning if that leaves
    // nobody; it must not be this function's job to go quiet.
    expect(new Set(dispatched()[0]!.recipientMemberIds)).toEqual(
      new Set(['pastor-1', 'head-1']),
    );
  });
});

describe('dispatchConcernsRaised — what the email carries', () => {
  it('carries the branch name and a link, and nothing else', async () => {
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);

    await dispatchConcernsRaised(makeDb([{ branchName: 'Bristol' }]), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    // No member name, no concern text, no note. A concern record is
    // special-category data, often about a child, and email is the least
    // controlled surface we have. This assertion is the rule written down:
    // it fails the moment somebody adds a helpful detail to the payload.
    expect(dispatched()[0]!.payload).toEqual({
      branchName: 'Bristol',
      portalUrl: expect.stringContaining('/concerns'),
    });
  });

  it('carries the same nothing on the welfare side', async () => {
    vi.mocked(recipients.resolveBranchSystemAdmins).mockResolvedValue(['bsa-1']);

    await dispatchConcernsRaised(makeDb([{ branchName: 'Bristol' }]), {
      branchId,
      followupId,
      welfare: true,
      safeguarding: false,
    });

    // Asserted separately from the safeguarding case rather than assumed from
    // it. A mutation that added a member name to this payload and not the
    // other one survived the first version of this suite, because the two
    // dispatches are two code paths and only one of them was pinned. Welfare
    // records are special-category data on the same footing.
    expect(dispatched()[0]!.payload).toEqual({
      branchName: 'Bristol',
      portalUrl: expect.stringContaining('/concerns'),
    });
  });

  it('puts no member id in the link', async () => {
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    // A URL is detail. It survives in browser history and in the forwarded
    // email, and the reader passes the inbox's own permission check anyway.
    const url = dispatched()[0]!.payload['portalUrl'] as string;
    expect(url).not.toContain(followupId);
    expect(url).toMatch(/\/concerns$/);
  });

  it('files the follow-up id on the event row but not in the payload', async () => {
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);

    await dispatchConcernsRaised(makeDb(), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    const call = (dispatchNotification as ReturnType<typeof vi.fn>).mock.calls[0]![1] as Record<
      string,
      unknown
    >;
    expect(call['subjectType']).toBe('member_followup');
    expect(call['subjectId']).toBe(followupId);
    expect(call['branchId']).toBe(branchId);
  });

  it('tells nobody when the branch row is missing', async () => {
    vi.mocked(recipients.resolveSafeguardingLeads).mockResolvedValue(['lead-1']);

    await dispatchConcernsRaised(makeDb([]), {
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });

    // "A concern was raised somewhere" is not actionable for a Head who holds
    // every branch. Unreachable short of a broken row, and logged there.
    expect(dispatchNotification).not.toHaveBeenCalled();
  });
});
