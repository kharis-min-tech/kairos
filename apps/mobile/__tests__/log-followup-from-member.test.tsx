/**
 * Logging a follow-up from a member's page, on mobile.
 *
 * `POST /api/followups` existed, was validated, and had no caller in either
 * app, so the three follow-up queues named people needing contact and nothing
 * anywhere could record that the contact had happened.
 *
 * Two decisions shape what is asserted here, both the user's (09/12/2026):
 * the control lives on the member's page rather than only inside a queue, so
 * contact can be recorded against anybody; and the logger declares the
 * context every time rather than it being inferred from the groups the member
 * happens to be in, because the resulting records are visible to different
 * people.
 */
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockGet = jest.fn();
const mockCreateBranchFollowup = jest.fn();
const mockCreateFellowshipFollowup = jest.fn();
const mockCreateDepartmentFollowup = jest.fn();
const mockFellowshipsList = jest.fn();
const mockDepartmentsList = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'm-1' }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...p }: { children?: React.ReactNode }) =>
      React.createElement(View, p, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    LinearGradient: ({ children, ...p }: { children?: React.ReactNode }) =>
      React.createElement(View, p, children),
  };
});

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => React.createElement(View) });
});

jest.mock('@/lib/alert', () => ({
  alert: { confirm: jest.fn(async () => false), info: jest.fn() },
}));

/** The signed-in caller. A different person from the subject unless a test says so. */
let mockViewerId = 'admin-1';
jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { id: mockViewerId, systemRole: 'admin' }, accessToken: null }),
}));

let mockSystemRole: 'admin' | 'member' = 'admin';
let mockHeldCaps: string[] | null = null; // null = holds everything
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({
    get systemRole() {
      return mockSystemRole;
    },
    grants: [],
    grantsOf: () => [],
    has: (cap: string) => (mockHeldCaps === null ? true : mockHeldCaps.includes(cap)),
  }),
  useRequireCapability: () => undefined,
  DIRECTORY_CAPABILITIES: [],
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    members: {
      get: (...a: unknown[]) => mockGet(...a),
      approve: jest.fn(),
      deactivate: jest.fn(),
      reactivate: jest.fn(),
      setMembershipClass: jest.fn(),
      followupHistory: jest.fn(async () => ({ data: [] })),
      roles: {
        list: jest.fn(async () => ({ data: [] })),
        listAll: jest.fn(async () => ({ data: [] })),
        assign: jest.fn(),
        remove: jest.fn(),
      },
    },
    followups: {
      createBranchFollowup: (...a: unknown[]) => mockCreateBranchFollowup(...a),
    },
    fellowships: {
      list: (...a: unknown[]) => mockFellowshipsList(...a),
      followups: { create: (...a: unknown[]) => mockCreateFellowshipFollowup(...a) },
    },
    departments: {
      list: (...a: unknown[]) => mockDepartmentsList(...a),
      followups: { create: (...a: unknown[]) => mockCreateDepartmentFollowup(...a) },
    },
    branches: { listWritable: jest.fn(async () => ({ data: [] })) },
  },
}));

import MemberDetail from '../app/members/[id]';

const member = {
  id: 'm-1',
  firstName: 'Grace',
  lastName: 'Mensah',
  email: 'grace@example.com',
  homeBranchId: 'b-1',
  branchName: 'Chatham',
  isActive: true,
  approvalStatus: 'approved',
  systemRole: 'member',
  redacted: false,
};

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemberDetail />
    </QueryClientProvider>,
  );
}

/** Fill the sheet's two required answers for a contact, then save. */
async function recordAContact(screen: ReturnType<typeof renderScreen>) {
  fireEvent.press(screen.getByText('Phone Call'));
  fireEvent.press(screen.getByText('Yes'));
  await act(async () => {
    fireEvent.press(screen.getByText('Save follow-up'));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSystemRole = 'admin';
  mockHeldCaps = null;
  mockViewerId = 'admin-1';
  mockGet.mockResolvedValue({ data: member });
  mockFellowshipsList.mockResolvedValue({ data: { data: [] } });
  mockDepartmentsList.mockResolvedValue({ data: { data: [] } });
  mockCreateBranchFollowup.mockResolvedValue({ data: { id: 'fu-1' } });
  mockCreateFellowshipFollowup.mockResolvedValue({ data: { id: 'fu-2' } });
  mockCreateDepartmentFollowup.mockResolvedValue({ data: { id: 'fu-3' } });
});

describe('logging a follow-up from a member page', () => {
  it('offers the control to a caller who may write to the member’s branch', async () => {
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('log-followup-open')).toBeTruthy());
  });

  it('offers nobody a way to log a follow-up on themselves, admin included', async () => {
    // Deliberately an ADMIN looking at their own page, who holds every
    // capability there is. A plain member would be kept out by the branch
    // gate anyway, so testing one proves nothing about the self rule: it is
    // the only case where `!isSelf` is the thing doing the work.
    //
    // The server wants branch:write on the SUBJECT's branch and a member
    // reading their own history has nothing to record against themselves.
    mockViewerId = 'm-1';
    const screen = renderScreen();
    await waitFor(() => expect(screen.getAllByText('Grace Mensah').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('log-followup-open')).toBeNull();
  });

  it('offers nothing to a caller with no write over the branch', async () => {
    mockSystemRole = 'member';
    mockHeldCaps = [];
    const screen = renderScreen();
    await waitFor(() => expect(screen.getAllByText('Grace Mensah').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('log-followup-open')).toBeNull();
  });

  it('records a pastoral follow-up against the member whose page it is', async () => {
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('log-followup-open')).toBeTruthy());
    fireEvent.press(screen.getByTestId('log-followup-open'));

    await recordAContact(screen);

    expect(mockCreateBranchFollowup).toHaveBeenCalledTimes(1);
    expect(mockCreateBranchFollowup.mock.calls[0][0]).toMatchObject({
      memberId: 'm-1',
      type: 'contact',
      methods: ['phone_call'],
      contactReached: true,
    });
    // Pastoral is the branch route, never a group one.
    expect(mockCreateFellowshipFollowup).not.toHaveBeenCalled();
    expect(mockCreateDepartmentFollowup).not.toHaveBeenCalled();
  });

  it('asks which context the contact was in, pastoral always offered', async () => {
    mockFellowshipsList.mockResolvedValue({
      data: { data: [{ id: 'f-1', fellowshipName: 'Mandeville K-Group' }] },
    });
    mockDepartmentsList.mockResolvedValue({
      data: { data: [{ id: 'd-1', departmentName: 'Ushers' }] },
    });
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('log-followup-open')).toBeTruthy());
    fireEvent.press(screen.getByTestId('log-followup-open'));

    await waitFor(() => expect(screen.getByTestId('followup-context-branch')).toBeTruthy());
    expect(screen.getByTestId('followup-context-fellowship:f-1')).toBeTruthy();
    expect(screen.getByTestId('followup-context-department:d-1')).toBeTruthy();
  });

  it('sends a fellowship-context follow-up to the fellowship, not the branch', async () => {
    // The context is not decoration: it decides which record is written, and
    // therefore who can read it afterwards.
    mockFellowshipsList.mockResolvedValue({
      data: { data: [{ id: 'f-1', fellowshipName: 'Mandeville K-Group' }] },
    });
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('log-followup-open')).toBeTruthy());
    fireEvent.press(screen.getByTestId('log-followup-open'));

    await waitFor(() => expect(screen.getByTestId('followup-context-fellowship:f-1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('followup-context-fellowship:f-1'));

    await recordAContact(screen);

    expect(mockCreateFellowshipFollowup).toHaveBeenCalledTimes(1);
    expect(mockCreateFellowshipFollowup.mock.calls[0][0]).toBe('f-1');
    expect(mockCreateFellowshipFollowup.mock.calls[0][1]).toBe('m-1');
    expect(mockCreateBranchFollowup).not.toHaveBeenCalled();
  });

  it('sends a department-context follow-up to the department', async () => {
    mockDepartmentsList.mockResolvedValue({
      data: { data: [{ id: 'd-1', departmentName: 'Ushers' }] },
    });
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByTestId('log-followup-open')).toBeTruthy());
    fireEvent.press(screen.getByTestId('log-followup-open'));

    await waitFor(() => expect(screen.getByTestId('followup-context-department:d-1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('followup-context-department:d-1'));

    await recordAContact(screen);

    expect(mockCreateDepartmentFollowup).toHaveBeenCalledTimes(1);
    expect(mockCreateDepartmentFollowup.mock.calls[0][0]).toBe('d-1');
    expect(mockCreateBranchFollowup).not.toHaveBeenCalled();
  });
});
