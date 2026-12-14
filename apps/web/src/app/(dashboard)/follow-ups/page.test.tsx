import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import FollowUpsPage from './page';

/**
 * The Follow-ups page, after the assignment model.
 *
 * The change these tests pin is that an ordinary member is no longer
 * redirected away. Being assigned a person is what confers the right to follow
 * them up (ruled 09/12/2026), so a member with no branch grant may now have
 * work here, and their own list has to live somewhere. What they must not see
 * is a branch queue the server will refuse.
 */

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(),
}));

const mockHas = vi.fn();
vi.mock('@/hooks/use-capabilities', () => ({
  useCapabilities: () => ({ has: mockHas }),
}));

const mockMine = vi.fn();
vi.mock('@/hooks/use-followup-assignments', () => ({
  useMyAssignedPeople: () => mockMine(),
  useFollowupAssignmentQueue: () => ({ data: [], isLoading: false, isError: false }),
  useAssignFollowup: () => ({ mutate: vi.fn(), isPending: false, isError: false, reset: vi.fn() }),
  useEndFollowupAssignment: () => ({ mutate: vi.fn(), isPending: false }),
}));

const empty = { data: [], isLoading: false };
vi.mock('@/hooks/use-followups', () => ({
  useFirstTimerQueue: () => empty,
  useNoGroupQueue: () => empty,
  useDueFollowups: () => empty,
}));

vi.mock('@/components/date-filter-calendar', () => ({
  DateFilterCalendar: () => null,
  useDateFilter: (rows: unknown[]) => ({ filtered: rows }),
  localDay: () => null,
}));

const assignedGrace = {
  kind: 'assigned_member' as const,
  id: 'assignment-1',
  memberId: 'grace-1',
  subjectName: 'Grace Mensah',
  photoUrl: null,
  phone: '07700 900123',
  email: 'grace@example.org',
  contextKind: 'branch' as const,
  contextName: null,
  assignedAt: '2026-12-01T10:00:00.000Z',
  lastContactedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockMine.mockReturnValue({ data: [], isLoading: false });
});

describe('FollowUpsPage', () => {
  it('keeps a member with no branch grant on the page', () => {
    mockHas.mockReturnValue(false);
    mockMine.mockReturnValue({ data: [assignedGrace], isLoading: false });

    render(<FollowUpsPage />);

    // It used to redirect them to the dashboard. An assignee has work here now.
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('Grace Mensah')).toBeInTheDocument();
  });

  it('hides the branch queues from a member with no grant', () => {
    mockHas.mockReturnValue(false);

    render(<FollowUpsPage />);

    expect(screen.getByRole('tab', { name: 'My people' })).toBeInTheDocument();
    // The server refuses these, so offering the tab would be offering a 403.
    expect(screen.queryByRole('tab', { name: 'First-timers' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Assignments' })).not.toBeInTheDocument();
  });

  it('shows every queue to branch leadership', () => {
    mockHas.mockReturnValue(true);

    render(<FollowUpsPage />);

    expect(screen.getByRole('tab', { name: 'First-timers' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Assignments' })).toBeInTheDocument();
  });

  it('shows the number an assignee needs to ring', () => {
    mockHas.mockReturnValue(false);
    mockMine.mockReturnValue({ data: [assignedGrace], isLoading: false });

    render(<FollowUpsPage />);

    // An active assignment widens the directory for that one person.
    // Everybody else in the branch still shows name, photo and branch.
    expect(screen.getByText(/07700 900123/)).toBeInTheDocument();
  });

  it('says somebody has never been contacted rather than leaving it blank', () => {
    mockHas.mockReturnValue(false);
    mockMine.mockReturnValue({ data: [assignedGrace], isLoading: false });

    render(<FollowUpsPage />);

    // The list is produced by the ASSIGNMENT, not by a follow-up, so the
    // never-contacted case is the normal one and has to read as a prompt.
    expect(screen.getByText(/never contacted/)).toBeInTheDocument();
  });

  it('tells an unassigned member who can hand them people', () => {
    mockHas.mockReturnValue(false);

    render(<FollowUpsPage />);

    expect(screen.getByText(/Nobody is assigned to you/)).toBeInTheDocument();
    expect(screen.getByText(/lead, or the branch pastor, can hand people to you/)).toBeInTheDocument();
  });
});
