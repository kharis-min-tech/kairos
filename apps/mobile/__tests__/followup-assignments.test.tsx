/**
 * The assigner's queue on mobile.
 *
 * What these tests pin is that the control tells the truth about what
 * assigning DOES. It is an access decision: it lets the assignee log follow-ups
 * on that person and shows them a telephone number everybody else in the branch
 * cannot see. A control that reads like "record who is calling Grace" would get
 * fifty boxes ticked.
 *
 * Mirrors apps/web/src/components/followup-assignments.test.tsx. The two
 * clients must not drift on what the copy promises.
 */
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockQueue = jest.fn();
const mockAssign = jest.fn();
const mockEnd = jest.fn();
const mockCandidates = jest.fn();
const mockAlertShow = jest.fn();

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...p }: { children?: React.ReactNode }) =>
      React.createElement(View, p, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => React.createElement(View) });
});

jest.mock('@/lib/alert', () => ({
  alert: { show: (...a: unknown[]) => mockAlertShow(...a) },
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    followups: {
      assignments: {
        queue: (...a: unknown[]) => mockQueue(...a),
        candidates: (...a: unknown[]) => mockCandidates(...a),
        assign: (...a: unknown[]) => mockAssign(...a),
        end: (...a: unknown[]) => mockEnd(...a),
      },
    },
    members: { list: jest.fn(async () => ({ data: { data: [] } })) },
  },
}));

import { FollowupAssignments } from '../components/followup-assignments';

const grace = {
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

const michael = {
  memberId: 'michael-1',
  firstName: 'Michael',
  lastName: 'Adeyemi',
  photoUrl: null,
  assignments: [],
  isUnassigned: true,
};

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <FollowupAssignments context={{ kind: 'department', departmentId: 'dept-1' }} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockQueue.mockResolvedValue({ data: [grace, michael] });
  mockAssign.mockResolvedValue({ data: { id: 'new-assignment' } });
  mockEnd.mockResolvedValue({ data: { id: 'assignment-1', isActive: false } });
});

describe('FollowupAssignments', () => {
  it('says what assigning actually does', async () => {
    const screen = renderPanel();

    // The sentence the whole control rests on. Without it a lead reads this as
    // a rota of who is phoning whom.
    await waitFor(() =>
      expect(
        screen.getByText(/lets them log follow-ups on that person and shows them their/i),
      ).toBeTruthy(),
    );
  });

  it('leads with how many people nobody holds', async () => {
    const screen = renderPanel();

    // The number before the list: it is what makes a lead act on a
    // fifty-person department.
    await waitFor(() => expect(screen.getByText('1 of 2 assigned to nobody.')).toBeTruthy());
  });

  it('flags the unheld rows in the list as well as in the count', async () => {
    const screen = renderPanel();

    await waitFor(() => expect(screen.getByText('Assigned to nobody')).toBeTruthy());
  });

  it('can narrow to the people nobody holds', async () => {
    const screen = renderPanel();
    await waitFor(() => expect(screen.getByText('Grace Mensah')).toBeTruthy());

    fireEvent.press(screen.getByText('Only unassigned'));

    expect(screen.getByText('Michael Adeyemi')).toBeTruthy();
    expect(screen.queryByText('Grace Mensah')).toBeNull();
  });

  it('asks before ending an assignment, and says nothing is deleted', async () => {
    const screen = renderPanel();
    await waitFor(() => expect(screen.getByText('Grace Mensah')).toBeTruthy());

    fireEvent.press(
      screen.getByLabelText('Stop Esther Boateng following up Grace Mensah'),
    );

    // The control is an X and an X usually means delete. Nothing here is
    // deleted: the row is ended and everything recorded stays on the profile.
    expect(mockAlertShow).toHaveBeenCalled();
    const cfg = mockAlertShow.mock.calls[0]![0] as { message: string; buttons: unknown[] };
    expect(cfg.message).toMatch(/stays on Grace's profile/);
    expect(mockEnd).not.toHaveBeenCalled();
  });

  it('ends the assignment only once confirmed', async () => {
    const screen = renderPanel();
    await waitFor(() => expect(screen.getByText('Grace Mensah')).toBeTruthy());

    fireEvent.press(screen.getByLabelText('Stop Esther Boateng following up Grace Mensah'));
    const cfg = mockAlertShow.mock.calls[0]![0] as {
      buttons: { label: string; onPress?: () => void }[];
    };
    cfg.buttons.find((b) => b.label === 'End assignment')!.onPress!();

    await waitFor(() => expect(mockEnd).toHaveBeenCalledWith('assignment-1'));
  });

  it('surfaces the server refusal rather than an empty roster', async () => {
    mockQueue.mockRejectedValue(
      new Error('Only the department lead, the deputy or the branch Main Pastor can assign follow-ups here'),
    );
    const screen = renderPanel();

    // A Branch Data Admin reaches this tab and is refused the read. Showing
    // "nobody here yet" instead would read as a data problem.
    await waitFor(() => expect(screen.getByText(/Only the department lead/)).toBeTruthy());
  });
});

/**
 * The end date, for the mass campaigns (option taken 15/12/2026).
 *
 * Deliberately NOT the same shape as web, and the difference is worth stating.
 * On web the date sits in the assign dialog beside the notes, one per
 * assignment. This screen has no dialog: picking somebody assigns them straight
 * away, which is also why it has never sent notes. So the date sits at the top
 * and applies to everything assigned from here, because a campaign has one end
 * date for two hundred people.
 */
describe('the campaign end date', () => {
  it('offers an end date, and says what leaving it empty means', async () => {
    mockQueue.mockResolvedValue({ data: [grace] });
    const screen = renderPanel();

    await waitFor(() => expect(screen.getByText(/New assignments end on/i)).toBeTruthy());
    expect(screen.getByText(/Leave it empty for ordinary follow-up/i)).toBeTruthy();
  });

  it('sends no expiry when none was set', async () => {
    mockQueue.mockResolvedValue({ data: [michael] });
    mockCandidates.mockResolvedValue({
      data: [
        { memberId: 'esther-1', firstName: 'Esther', lastName: 'Boateng', photoUrl: null },
      ],
    });
    mockAssign.mockResolvedValue({ data: { id: 'a-9' } });
    const screen = renderPanel();

    await waitFor(() => expect(screen.getByText(/Michael/)).toBeTruthy());
    fireEvent.press(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(screen.getByText(/Esther Boateng/)).toBeTruthy());
    fireEvent.press(screen.getByText(/Esther Boateng/));

    // The common case, and the whole of the Follow-Up Team's weekly work.
    await waitFor(() => expect(mockAssign).toHaveBeenCalled());
    expect(mockAssign.mock.calls[0]![0]).not.toHaveProperty('expiresAt');
  });

  it('shows when an assignment runs out, on the chip', async () => {
    mockQueue.mockResolvedValue({
      data: [
        {
          ...grace,
          assignments: [{ ...grace.assignments[0], expiresAt: '2026-12-20T23:59:59.000Z' }],
        },
      ],
    });
    const screen = renderPanel();

    // UK order, via the shared formatter. A campaign assignment that does not
    // say when it ends reads as a standing one.
    await waitFor(() => expect(screen.getByText(/until 20\/12\/2026/i)).toBeTruthy());
  });
});
