import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { FollowupAssignmentQueueRow } from '@kairos/types';
import { FollowupAssignmentsPanel } from './followup-assignments';

/**
 * The assigner's queue.
 *
 * What these tests pin is that the panel tells the truth about what assigning
 * DOES. It is an access decision: it lets the assignee log follow-ups on that
 * person and shows them a telephone number everybody else in the branch cannot
 * see. A control that reads like "record who is calling Grace" would get fifty
 * boxes ticked, so the copy is part of the contract, not decoration.
 */

const mockQueue = vi.fn();
const mockAssign = vi.fn();
const mockEnd = vi.fn();

vi.mock('@/hooks/use-followup-assignments', () => ({
  useFollowupAssignmentQueue: (...a: unknown[]) => mockQueue(...a),
  useAssignFollowup: () => ({ mutate: mockAssign, isPending: false, isError: false, reset: vi.fn() }),
  useEndFollowupAssignment: () => ({ mutate: mockEnd, isPending: false }),
}));

vi.mock('@/hooks/use-members', () => ({
  useMembers: () => ({
    data: {
      data: [
        {
          id: 'esther-1',
          firstName: 'Esther',
          lastName: 'Boateng',
          branchName: 'London Central',
          photoUrl: null,
        },
      ],
    },
    isLoading: false,
  }),
}));

vi.mock('@/hooks/use-debounced', () => ({ useDebounced: (v: string) => v }));

const grace: FollowupAssignmentQueueRow = {
  memberId: 'grace-1',
  firstName: 'Grace',
  lastName: 'Mensah',
  photoUrl: null,
  assignments: [
    {
      id: 'assignment-1',
      memberId: 'grace-1',
      assignedToId: 'esther-1',
      assignedToFirstName: 'Esther',
      assignedToLastName: 'Boateng',
      assignedAt: '2026-12-01T10:00:00.000Z',
      notes: null,
    },
  ],
  isUnassigned: false,
};

const michael: FollowupAssignmentQueueRow = {
  memberId: 'michael-1',
  firstName: 'Michael',
  lastName: 'Adeyemi',
  photoUrl: null,
  assignments: [],
  isUnassigned: true,
};

function setQueue(rows: FollowupAssignmentQueueRow[], overrides: Record<string, unknown> = {}) {
  mockQueue.mockReturnValue({ data: rows, isLoading: false, isError: false, ...overrides });
}

function renderPanel() {
  return render(
    <FollowupAssignmentsPanel
      context={{ kind: 'department', departmentId: 'dept-1' }}
      rosterNoun="members in this department"
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('FollowupAssignmentsPanel', () => {
  it('says what assigning actually does', () => {
    setQueue([grace]);
    renderPanel();

    // The sentence the whole control rests on. Without it a lead reads this
    // as a rota of who is phoning whom.
    expect(
      screen.getByText(/lets them log follow-ups on that person and shows them their/i),
    ).toBeInTheDocument();
  });

  it('leads with how many people nobody holds', () => {
    setQueue([grace, michael]);
    renderPanel();

    // The number before the list: "one of two is assigned to nobody" is the
    // fact that makes a lead act on a fifty-person department.
    expect(screen.getByText(/1 of 2 person is assigned to nobody|1 of 2 people are assigned to nobody/i))
      .toBeInTheDocument();
  });

  it('flags the unheld rows in the list as well as in the count', () => {
    setQueue([grace, michael]);
    renderPanel();

    expect(screen.getByText('Assigned to nobody')).toBeInTheDocument();
  });

  it('can narrow to the people nobody holds', () => {
    setQueue([grace, michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /only unassigned/i }));

    expect(screen.getByText('Michael Adeyemi')).toBeInTheDocument();
    expect(screen.queryByText('Grace Mensah')).not.toBeInTheDocument();
  });

  it('offers no filter when everybody is held', () => {
    setQueue([grace]);
    renderPanel();

    expect(screen.getByText(/Everyone here is assigned to somebody/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /only unassigned/i })).not.toBeInTheDocument();
  });

  it('assigns with the context it was given, not a guessed one', async () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    fireEvent.change(screen.getByLabelText(/Search for the member/i), {
      target: { value: 'Esther' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Esther Boateng/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));

    // The context travels in the request. An assignment made in a department
    // must not grant reach in the subject's fellowship, which is the entire
    // reason the table carries a context.
    await waitFor(() => expect(mockAssign).toHaveBeenCalled());
    expect(mockAssign.mock.calls[0]![0]).toMatchObject({
      contextKind: 'department',
      departmentId: 'dept-1',
      memberId: 'michael-1',
      assignedToId: 'esther-1',
    });
  });

  it('leaves out anyone already following the subject up', () => {
    setQueue([grace]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    fireEvent.change(screen.getByLabelText(/Search for the member/i), {
      target: { value: 'Esther' },
    });

    // Esther already holds Grace. Offering her again would produce a conflict
    // the server rejects, so the dialog says why the list is empty instead.
    expect(screen.queryByRole('button', { name: /Esther Boateng/i })).not.toBeInTheDocument();
    expect(screen.getByText(/already following Grace up is left out/i)).toBeInTheDocument();
  });

  it('says nothing is deleted when ending an assignment', async () => {
    setQueue([grace]);
    renderPanel();

    fireEvent.click(
      screen.getByRole('button', { name: /Stop Esther Boateng following up Grace Mensah/i }),
    );

    // The control is an X and an X usually means delete. Nothing here is
    // deleted: the row is ended and everything recorded stays on the profile.
    expect(await screen.findByText(/stays on Grace Mensah's profile/i)).toBeInTheDocument();
  });

  it('ends the assignment, not the member', async () => {
    setQueue([grace]);
    renderPanel();

    fireEvent.click(
      screen.getByRole('button', { name: /Stop Esther Boateng following up Grace Mensah/i }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /End assignment/i }));

    expect(mockEnd).toHaveBeenCalledWith('assignment-1', expect.anything());
  });

  it('surfaces the server refusal rather than an empty roster', () => {
    setQueue([], { isError: true, error: new Error('Only the department lead, the deputy or the branch Main Pastor can assign follow-ups here') });
    renderPanel();

    // A Branch Data Admin reaches this panel and is refused the read. Showing
    // "no members yet" instead would read as a data problem.
    expect(screen.getByText(/Only the department lead/i)).toBeInTheDocument();
  });
});
