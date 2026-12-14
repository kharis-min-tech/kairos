import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BackfillCandidate } from '@kairos/types';

const BRANCH = 'branch-1';

let hasBranchWrite = true;
vi.mock('@/hooks/use-capabilities', () => ({
  useCapabilities: () => ({ has: () => hasBranchWrite, grants: [], grantsOf: () => [], systemRole: 'member' }),
}));

vi.mock('@/hooks/use-branches', () => ({
  useWritableBranches: () => ({
    data: [
      { id: BRANCH, branchName: 'Chatham' },
      { id: 'branch-2', branchName: 'Bristol' },
    ],
    isLoading: false,
  }),
}));

let candidates: BackfillCandidate[] = [];
let lastCandidatesParams: Record<string, unknown> | null = null;
const recordMutate = vi.fn(() => Promise.resolve({ recorded: 1, skipped: [], unknown: [] }));
const matchMutate = vi.fn(() =>
  Promise.resolve({ matched: [], alreadyRecorded: [], notFound: [], ambiguous: [] }),
);

vi.mock('@/hooks/use-backfill', () => ({
  useBackfillCandidates: (params: Record<string, unknown>) => {
    lastCandidatesParams = params;
    return {
      data: { items: candidates, total: candidates.length, page: 1, limit: 25 },
      isLoading: false,
      isError: false,
      error: null,
    };
  },
  useMatchBackfillLines: () => ({ mutateAsync: matchMutate, isPending: false }),
  useRecordBackfill: () => ({
    mutateAsync: recordMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
}));

import BackfillPage from './page';

function candidate(over: Partial<BackfillCandidate> = {}): BackfillCandidate {
  return {
    memberId: 'm1',
    firstName: 'Grace',
    lastName: 'Mensah',
    email: 'grace@example.com',
    membershipCompleted: false,
    membershipCompletedAt: null,
    newBelieversCompleted: false,
    newBelieversCompletedAt: null,
    alreadyRecorded: false,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  hasBranchWrite = true;
  candidates = [];
  lastCandidatesParams = null;
});

async function pickBranch(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /select a branch/i }));
  await user.click(await screen.findByText('Chatham'));
}

describe('BackfillPage', () => {
  it('refuses a caller without branch:write', () => {
    hasBranchWrite = false;
    render(<BackfillPage />);
    expect(screen.getByText(/need branch admin rights/i)).toBeInTheDocument();
  });

  it('says on the page that this is not the ongoing path', () => {
    render(<BackfillPage />);
    // The single most important thing on the screen: an admin who thinks this
    // is how completions are normally recorded will double-record every cohort.
    expect(screen.getByText(/certified automatically/i)).toBeInTheDocument();
  });

  it('asks for no members until a branch is chosen', () => {
    render(<BackfillPage />);
    expect(screen.getByText(/choose a branch/i)).toBeInTheDocument();
    expect(lastCandidatesParams?.['branchId']).toBe('');
  });

  it('defaults to a blank date, which is a real answer and not a missing one', async () => {
    const user = userEvent.setup();
    candidates = [candidate()];
    render(<BackfillPage />);
    await pickBranch(user);

    expect(screen.getByLabelText(/date unknown/i)).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Grace Mensah' }));
    await user.click(screen.getByRole('button', { name: /record 1 as New Believers/i }));

    expect(recordMutate).toHaveBeenCalledWith(
      expect.objectContaining({ completedAt: null, memberIds: ['m1'] }),
    );
  });

  it('shows an already-recorded member, disabled, rather than hiding them', async () => {
    const user = userEvent.setup();
    candidates = [
      candidate({ alreadyRecorded: true, newBelieversCompleted: true, newBelieversCompletedAt: '2024-02-04' }),
    ];
    render(<BackfillPage />);
    await pickBranch(user);

    // Hiding them reads as an incomplete directory: the admin cannot tell
    // whether Grace is done or simply absent.
    expect(screen.getByText('Grace Mensah')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Grace Mensah' })).toBeDisabled();
    expect(screen.getByText('04/02/2024')).toBeInTheDocument();
  });

  it('says the date is not recorded rather than printing a dash', async () => {
    const user = userEvent.setup();
    candidates = [
      candidate({ alreadyRecorded: true, newBelieversCompleted: true, newBelieversCompletedAt: null }),
    ];
    render(<BackfillPage />);
    await pickBranch(user);
    expect(screen.getByText(/date not recorded/i)).toBeInTheDocument();
  });

  it('clears the selection when the class is switched', async () => {
    const user = userEvent.setup();
    candidates = [candidate()];
    render(<BackfillPage />);
    await pickBranch(user);

    await user.click(screen.getByRole('checkbox', { name: 'Grace Mensah' }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    // A tick means "record THIS class for this person". Carrying it across a
    // class change would record Membership for somebody chosen for New
    // Believers.
    await user.click(screen.getByRole('button', { name: 'Membership' }));
    expect(screen.getByText('0 selected')).toBeInTheDocument();
  });

  it('clears the selection when the branch is switched', async () => {
    const user = userEvent.setup();
    candidates = [candidate()];
    render(<BackfillPage />);
    await pickBranch(user);
    await user.click(screen.getByRole('checkbox', { name: 'Grace Mensah' }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /chatham/i }));
    await user.click(await screen.findByText('Bristol'));
    // Members belong to one branch, so a tick from the previous branch would be
    // rejected by the server anyway.
    expect(screen.getByText('0 selected')).toBeInTheDocument();
  });

  it('cannot submit with nothing ticked', async () => {
    const user = userEvent.setup();
    candidates = [candidate()];
    render(<BackfillPage />);
    await pickBranch(user);
    expect(screen.getByRole('button', { name: /record .*as New Believers/i })).toBeDisabled();
  });

  it('warns that the two classes are separate records', () => {
    render(<BackfillPage />);
    expect(screen.getByText(/does not make someone a Member/i)).toBeInTheDocument();
  });
});
