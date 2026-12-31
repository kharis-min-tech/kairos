/**
 * Church-scoped roles on the mobile member screen.
 *
 * Three roles reach the whole church rather than one branch: Safeguarding
 * Head, Membership Admin and Gift Aid Admin. This screen asked for a branch
 * before it would enable Assign, and rendered `branchName` under every role
 * it listed, so granting Gift Aid Admin meant answering a mandatory question
 * the grant then ignored, and the role afterwards read "London Central" about
 * authority over every branch.
 *
 * The screen had no test at all, which is the pattern this sweep keeps
 * finding: the surface with no coverage is the surface with the hole.
 */
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockGet = jest.fn();
const mockRolesList = jest.fn();
const mockRolesListAll = jest.fn();
const mockRolesAssign = jest.fn();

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
  return { LinearGradient: ({ children, ...p }: { children?: React.ReactNode }) =>
    React.createElement(View, p, children) };
});

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => React.createElement(View) });
});

jest.mock('@/lib/alert', () => ({
  alert: { confirm: jest.fn(async () => false), info: jest.fn() },
}));
import { alert } from '@/lib/alert';

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { id: 'admin-1', systemRole: 'admin' }, accessToken: null }),
}));

// Configurable, because the point of the widening is that a branch
// administrator and a platform admin now see different things.
let mockSystemRole: 'admin' | 'member' = 'admin';
let mockHeldCaps: string[] | null = null; // null = holds everything
const mockRbacBranchIds = new Set(['b-1']);

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({
    get systemRole() {
      return mockSystemRole;
    },
    grants: [],
    grantsOf: () => [],
    has: (cap: string, scope?: { kind: string; id: string }) => {
      if (mockHeldCaps === null) return true;
      if (!mockHeldCaps.includes(cap)) return false;
      // branch:rbac is held over b-1 only, so "my own branch and no further"
      // is observable rather than assumed.
      if (cap === 'branch:rbac' && scope?.kind === 'branch') return mockRbacBranchIds.has(scope.id);
      return true;
    },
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
        list: (...a: unknown[]) => mockRolesList(...a),
        listAll: (...a: unknown[]) => mockRolesListAll(...a),
        assign: (...a: unknown[]) => mockRolesAssign(...a),
        remove: jest.fn(),
      },
    },
    fellowships: { list: jest.fn(async () => ({ data: { data: [] } })) },
    departments: { list: jest.fn(async () => ({ data: { data: [] } })) },
    branches: {
      listWritable: jest.fn(async () => ({
        data: [
          { id: 'b-1', branchName: 'London Central' },
          { id: 'b-2', branchName: 'Bristol' },
        ],
      })),
    },
  },
}));

import MemberDetail from '../app/members/[id]';

const member = {
  id: 'm-1',
  firstName: 'Esther',
  lastName: 'Okoro',
  email: 'esther@example.com',
  homeBranchId: 'b-1',
  branchName: 'London Central',
  isActive: true,
  approvalStatus: 'approved',
  systemRole: 'member',
  redacted: false,
};

const churchRoleRow = {
  id: 'ra-1',
  roleId: 'role-gift-aid',
  roleName: 'Gift Aid Admin',
  branchId: 'b-1',
  branchName: 'London Central',
  scopeKind: 'church',
  scopeId: '00000000-0000-0000-0000-000000000000',
  assignedDate: '2026-01-01',
  isActive: true,
};

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemberDetail />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSystemRole = 'admin';
  mockHeldCaps = null;
  mockGet.mockResolvedValue({ data: member });
  mockRolesList.mockResolvedValue({ data: [] });
  mockRolesListAll.mockResolvedValue({ data: [] });
  mockRolesAssign.mockResolvedValue({ data: { id: 'ra-9' } });
});

describe('the member screen tells a church-wide role from a branch one', () => {
  it('labels an assigned church role Church-wide, not the branch it is filed in', async () => {
    mockRolesList.mockResolvedValue({ data: [churchRoleRow] });
    const { getByText, queryAllByText } = renderScreen();

    // `Badge` uppercases its label, so the role name is on screen as
    // "GIFT AID ADMIN".
    await waitFor(() => expect(getByText('GIFT AID ADMIN')).toBeTruthy());
    expect(getByText('Church-wide')).toBeTruthy();
    // The hero shows the member's branch, so this asserts the name appears
    // once (the hero) rather than twice (hero plus the role's scope line).
    expect(queryAllByText('London Central')).toHaveLength(1);
  });

  it('labels a branch role with its branch', async () => {
    mockRolesList.mockResolvedValue({
      data: [{ ...churchRoleRow, roleName: 'Branch Data Admin', scopeKind: 'branch' }],
    });
    const { getByText, queryAllByText } = renderScreen();

    await waitFor(() => expect(getByText('BRANCH DATA ADMIN')).toBeTruthy());
    expect(queryAllByText('London Central')).toHaveLength(2);
  });

  it('drops the branch question once a church role is picked, and sends no branchId', async () => {
    mockRolesListAll.mockResolvedValue({
      data: [{ id: 'role-gift-aid', roleName: 'Gift Aid Admin', description: null, scopeKind: 'church' }],
    });
    const { getByText, findByLabelText, queryByText } = renderScreen();

    fireEvent.press(await findByLabelText('Add role'));

    await waitFor(() => expect(getByText('Gift Aid Admin')).toBeTruthy());
    fireEvent.press(getByText('Gift Aid Admin'));

    // The branch row is gone and the copy says why, rather than leaving an
    // unanswerable question on screen.
    expect(queryByText('Branch')).toBeNull();
    expect(getByText(/covers the whole church/i)).toBeTruthy();

    fireEvent.press(getByText('Assign'));

    await waitFor(() => expect(mockRolesAssign).toHaveBeenCalled());
    // No branchId at all, not the default branch sitting in picker state: the
    // server files a church row under the member's home branch, and sending a
    // stale pick would put the filing handle somewhere arbitrary.
    expect(mockRolesAssign).toHaveBeenCalledWith('m-1', { roleId: 'role-gift-aid' });
  });

  it('still asks for a branch when the picked role is branch-scoped', async () => {
    mockRolesListAll.mockResolvedValue({
      data: [{ id: 'role-bda', roleName: 'Branch Data Admin', description: null, scopeKind: 'branch' }],
    });
    const { getByText, findByLabelText } = renderScreen();

    fireEvent.press(await findByLabelText('Add role'));

    await waitFor(() => expect(getByText('Branch Data Admin')).toBeTruthy());
    fireEvent.press(getByText('Branch Data Admin'));

    expect(getByText('Branch')).toBeTruthy();
    expect(getByText(/Pick a role and the branch/i)).toBeTruthy();
  });
});

// ── the revoke confirmation ───────────────────────────────

describe('the revoke confirmation says what it is about to take away', () => {
  it('names the whole church for a church-wide role', async () => {
    // A mutation that pointed this line back at `branchName` passed every
    // other case in this file, because nothing asserted the dialog text. The
    // dialog is the last thing between an admin and removing authority they
    // may not have meant to, so it is the sentence that most needs to be true.
    mockRolesList.mockResolvedValue({ data: [churchRoleRow] });
    const { findByText } = renderScreen();

    fireEvent(await findByText('GIFT AID ADMIN'), 'longPress');

    await waitFor(() => expect(alert.confirm).toHaveBeenCalled());
    const { message } = (alert.confirm as jest.Mock).mock.calls[0]![0];
    expect(message).toContain('Church-wide');
    expect(message).not.toContain('London Central');
  });

  it('names the branch for a branch role', async () => {
    mockRolesList.mockResolvedValue({
      data: [{ ...churchRoleRow, roleName: 'Branch Data Admin', scopeKind: 'branch' }],
    });
    const { findByText } = renderScreen();

    fireEvent(await findByText('BRANCH DATA ADMIN'), 'longPress');

    await waitFor(() => expect(alert.confirm).toHaveBeenCalled());
    const { message } = (alert.confirm as jest.Mock).mock.calls[0]![0];
    expect(message).toContain('London Central');
  });
});

// ── who sees the controls at all ──────────────────────────

/**
 * This screen already offered role management to a `branch:rbac` holder while
 * every roles route was `requireRole('admin')`, so the button was there and
 * the server refused it. The server now agrees. These pin the two halves that
 * are the client's job: a Branch Data Admin holds `branch:write` and not
 * `branch:rbac` and must see nothing, and a branch administrator must not be
 * offered the three church-wide roles or a branch they do not administer.
 */
describe('who may hand out a role on mobile', () => {
  const asBranchAdmin = () => {
    mockSystemRole = 'member';
    mockHeldCaps = ['branch:read', 'branch:write', 'branch:rbac', 'signup:approve'];
  };

  it('offers the add-role control to a branch administrator', async () => {
    asBranchAdmin();
    const { findByLabelText } = renderScreen();
    expect(await findByLabelText('Add role')).toBeTruthy();
  });

  it('offers nothing to a Branch Data Admin, who holds no branch:rbac', async () => {
    // An ops role able to appoint its own successors would be a way out of
    // being an ops role, which is why BranchDataAdmin does not carry it.
    mockSystemRole = 'member';
    mockHeldCaps = ['branch:read', 'branch:write', 'signup:approve'];
    const { findByText, queryByLabelText } = renderScreen();

    await findByText('No roles assigned.');
    expect(queryByLabelText('Add role')).toBeNull();
  });

  it('does not offer a branch administrator the church-wide roles', async () => {
    asBranchAdmin();
    mockRolesListAll.mockResolvedValue({
      data: [
        { id: 'role-bda', roleName: 'Branch Data Admin', description: null, scopeKind: 'branch' },
        { id: 'role-gift-aid', roleName: 'Gift Aid Admin', description: null, scopeKind: 'church' },
      ],
    });
    const { findByLabelText, findByText, queryByText } = renderScreen();

    fireEvent.press(await findByLabelText('Add role'));

    await findByText('Branch Data Admin');
    expect(queryByText('Gift Aid Admin')).toBeNull();
  });

  it('offers a branch administrator only the branches they administer', async () => {
    // `listWritable` is branch:write, so Bristol comes back from the server
    // and has to be dropped here. Offering it would mean picking Bristol and
    // getting a 403 with nothing on screen to explain it.
    asBranchAdmin();
    mockRolesListAll.mockResolvedValue({
      data: [{ id: 'role-bda', roleName: 'Branch Data Admin', description: null, scopeKind: 'branch' }],
    });
    const { findByLabelText, findByText, queryAllByText, queryByText } = renderScreen();

    fireEvent.press(await findByLabelText('Add role'));
    fireEvent.press(await findByText('Branch Data Admin'));

    // Twice: the hero's branch line and the branch chip in the sheet.
    expect(queryAllByText('London Central')).toHaveLength(2);
    // Bristol came back from `listWritable` and was dropped here. This is the
    // assertion that matters: offering it would mean picking Bristol and
    // getting a 403 with nothing on screen to explain it.
    expect(queryByText('Bristol')).toBeNull();
  });

  it('offers a platform admin every writable branch and the church roles', async () => {
    mockRolesListAll.mockResolvedValue({
      data: [{ id: 'role-gift-aid', roleName: 'Gift Aid Admin', description: null, scopeKind: 'church' }],
    });
    const { findByLabelText, findByText } = renderScreen();

    fireEvent.press(await findByLabelText('Add role'));

    expect(await findByText('Gift Aid Admin')).toBeTruthy();
  });
});
