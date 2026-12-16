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
  useAssignmentCandidates: (params: unknown) => mockCandidates(params),
}));

vi.mock('@/hooks/use-members', () => ({
  useMembers: (...a: unknown[]) => mockMembers(...(a as [unknown, unknown])),
}));

/**
 * The branch directory, reached only from the branch queue and only once
 * something is typed. Samuel is in no group at all, which is the campaign case:
 * on the branch queue anyone in the branch may be given work.
 */
const mockMembers = vi.fn((_params?: unknown, _enabled?: unknown) => ({
  data: {
    data: [
      { id: 'dorcas-1', firstName: 'Dorcas', lastName: 'Mensah', photoUrl: null },
    ],
  },
  isLoading: false,
}));

vi.mock('@/hooks/use-debounced', () => ({ useDebounced: (v: string) => v }));

/**
 * The eligible assignees. Since the ruling of 14/12/2026 the dialog offers this
 * list and not the member directory, so Esther is here because she is in the
 * group, not because somebody typed her name.
 */
const mockCandidates = vi.fn((_params?: unknown) => ({
  data: [
    { memberId: 'esther-1', firstName: 'Esther', lastName: 'Boateng', photoUrl: null },
    { memberId: 'michael-1', firstName: 'Michael', lastName: 'Owusu', photoUrl: null },
    { memberId: 'samuel-1', firstName: 'Samuel', lastName: 'Adeyemi', photoUrl: null },
  ],
  isLoading: false,
}));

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
      // Null is the common case: it runs until somebody ends it.
      expiresAt: null,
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
    // Esther already holds Grace. Offering her again would produce a conflict
    // the server rejects, so she is dropped from an otherwise eligible list
    // while Michael, who is equally in the group, stays.
    expect(screen.queryByRole('button', { name: /Esther Boateng/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Michael Owusu/i })).toBeInTheDocument();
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

/**
 * The ruling of 14/12/2026. The dialog must not offer somebody the server will
 * refuse, which is the same failure shape as a branch picker offering branches
 * a grant does not cover.
 */
describe('the assign dialog offers only eligible people', () => {
  it('asks the server for the context, not the member directory', () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));

    expect(mockCandidates).toHaveBeenCalled();
    expect(mockCandidates.mock.calls[0]![0]).toMatchObject({
      contextKind: 'department',
      departmentId: 'dept-1',
    });
  });

  it('names the group it is choosing from', () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));

    // An usher head cannot hand somebody to the choir, so the label says which
    // group the list is, rather than "search for the member".
    expect(
      screen.getByLabelText(/Choose another member of this department/i),
    ).toBeInTheDocument();
  });

  it('filters the loaded list rather than searching', () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    // Empty box shows the whole group: a lead dividing a department up wants
    // to see who is there, not to guess names. Michael is the subject, so he
    // is absent, which is the no-self-assignment rule showing up in the UI.
    expect(screen.getByRole('button', { name: /Esther Boateng/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Michael Owusu/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Choose another member/i), {
      target: { value: 'Adeyemi' },
    });

    expect(screen.queryByRole('button', { name: /Esther Boateng/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Samuel Adeyemi/i })).toBeInTheDocument();
  });
});

/**
 * The branch queue runs mass follow-up campaigns in which anyone may be
 * assigned anyone for a few days (corrected 14/12/2026). So the branch dialog
 * shows the Follow-Up Team first, being the answer week to week, and searches
 * the whole branch the moment somebody types. The shortlist is a shortcut and
 * never a gate.
 */
describe('the branch queue dialog', () => {
  function renderBranch() {
    return render(
      <FollowupAssignmentsPanel
        context={{ kind: 'branch', branchId: 'branch-1' }}
        rosterNoun="members in no group"
      />,
    );
  }

  it('shows the Follow-Up Team before anything is typed, and searches nobody', () => {
    setQueue([grace]);
    renderBranch();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));

    expect(screen.getByRole('button', { name: /Michael Owusu/i })).toBeInTheDocument();
    // The directory is not touched until the assigner asks for it.
    expect(mockMembers.mock.calls[0]?.[1]).toBeFalsy();
  });

  it('reaches anyone in the branch once something is typed', () => {
    setQueue([grace]);
    renderBranch();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    fireEvent.change(screen.getByLabelText(/Follow-Up Team, or search anyone/i), {
      target: { value: 'Dorcas' },
    });

    // Dorcas is in no group and not on the Follow-Up Team: she exists only in
    // the branch directory. Before the correction the branch dialog could not
    // reach her at all, which would have made a campaign impossible from the UI.
    expect(screen.getByRole('button', { name: /Dorcas Mensah/i })).toBeInTheDocument();
    expect(mockMembers.mock.calls.at(-1)![0]).toMatchObject({
      search: 'Dorcas',
      branchId: 'branch-1',
    });
  });

  it('never searches the directory from inside a group', () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    fireEvent.change(screen.getByLabelText(/Choose another member/i), {
      target: { value: 'Dorcas' },
    });

    // A group's eligible set IS its roster, so reaching the directory here
    // would offer the choir member the server refuses.
    expect(mockMembers.mock.calls.every((c) => !c[1])).toBe(true);
    expect(screen.queryByRole('button', { name: /Dorcas Mensah/i })).not.toBeInTheDocument();
  });
});

/**
 * The end date, for the mass campaigns. A campaign assignment that does not say
 * when it runs out reads as a standing one.
 */
describe('the end date', () => {
  it('is offered as optional, and says what leaving it empty means', () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Esther Boateng/i }));

    expect(screen.getByLabelText(/Ends on \(optional\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Leave this empty for an ordinary assignment/i)).toBeInTheDocument();
  });

  it('sends no expiry when none was chosen', async () => {
    setQueue([michael]);
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Esther Boateng/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/i }));

    // The common case, and the whole of the Follow-Up Team's weekly work: it
    // runs until somebody ends it.
    await waitFor(() => expect(mockAssign).toHaveBeenCalled());
    expect(mockAssign.mock.calls[0]![0]).not.toHaveProperty('expiresAt');
  });

  it('shows when an assignment runs out, on the row', () => {
    setQueue([
      {
        ...grace,
        assignments: [{ ...grace.assignments[0]!, expiresAt: '2026-12-20T23:59:59.000Z' }],
      },
    ]);
    renderPanel();

    // UK order, via the shared formatter. A campaign is invisible otherwise.
    expect(screen.getByText(/until 20\/12\/2026/i)).toBeInTheDocument();
  });

  it('says nothing about an end date on a standing assignment', () => {
    setQueue([grace]);
    renderPanel();

    expect(screen.queryByText(/^until /i)).not.toBeInTheDocument();
  });
});
