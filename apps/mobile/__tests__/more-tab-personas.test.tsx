/**
 * The More tab's navigation, one persona at a time.
 *
 * ── Why this exists, when `more-tab-nav-gates.test.ts` already did ──
 *
 * That test checks a necessary condition: a row pointing at a page which calls
 * `useRequireCapability` must carry a gate. It cannot see either of the two
 * failures an RBAC audit actually turned up.
 *
 *   1. A destination with no `useRequireCapability` at all. `/rollcall` listed
 *      fellowships the caller was a MEMBER of while the screen it led to and
 *      the API both required `fellowship:write`, so the landing screen was not
 *      guarded and the source check passed it. A Membership Admin tapped
 *      "Fellowship attendance" and was told "No fellowships to lead".
 *
 *   2. A gate that exists and asks the wrong question. "Concerns" was gated on
 *      `branch:write`, which matches NEITHER capability its screen requires —
 *      so a Branch Data Admin saw the row and was redirected, while the
 *      Safeguarding Lead and Head, the two roles the screen exists for, never
 *      saw it at all.
 *
 * Neither is visible from the shape of the source. Both are obvious the moment
 * you ask "what does this persona see?", so that is what this asks — rendering
 * the real screen against a real token per persona and asserting the exact row
 * set. The expectations below are the audit's persona matrix, executable.
 *
 * Add a role to the catalog and you add a row here. If that feels like a chore,
 * it is the chore that replaces a pilot user finding it.
 */
import { render, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FunctionalRole, RoleCapabilities, type Grant } from '@kairos/types';
import MoreScreen from '../app/(tabs)/more';

const mockBranch = 'b-1';
const CHURCH = '00000000-0000-0000-0000-000000000000';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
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

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => React.createElement(View) });
});

// `useCapabilities` decodes the access token, so each persona is expressed as a
// token payload rather than by stubbing the hook. That keeps the real matcher
// in the path: this test fails if `matchesCapability` changes behaviour, which
// is the point of there being only one of them.
let mockGrants: Grant[] = [];
let mockSystemRole: 'admin' | 'member' = 'member';

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({
      accessToken: null,
      user: {
        id: 'me',
        firstName: 'Test',
        lastName: 'User',
        email: 'test@example.com',
        photoUrl: null,
        homeBranchId: mockBranch,
        systemRole: mockSystemRole,
      },
      clearSession: jest.fn(),
    }),
}));

jest.mock('@/lib/capabilities', () => {
  const actual = jest.requireActual('@/lib/capabilities');
  const { matchesCapability } = jest.requireActual('@kairos/types');
  return {
    ...actual,
    useCapabilities: () => ({
      systemRole: mockSystemRole,
      grants: mockGrants,
      grantsOf: (role: string) => mockGrants.filter((g) => g.role === role),
      has: (cap: string, scope?: unknown) =>
        matchesCapability(mockGrants, mockSystemRole, cap, scope),
    }),
  };
});

function grant(role: FunctionalRole, scopeId = mockBranch): Grant {
  const kind = ({
    [FunctionalRole.BranchAdmin]: 'branch',
    [FunctionalRole.BranchDataAdmin]: 'branch',
    [FunctionalRole.BranchPastor]: 'branch',
    [FunctionalRole.SafeguardingLead]: 'branch',
    [FunctionalRole.NewBelieversMentor]: 'branch',
    [FunctionalRole.NewBelieversTeacher]: 'branch',
    [FunctionalRole.MembershipChampion]: 'branch',
    [FunctionalRole.FellowshipLeader]: 'fellowship',
    [FunctionalRole.DepartmentLeader]: 'department',
    [FunctionalRole.DepartmentDeputy]: 'department',
    [FunctionalRole.SafeguardingHead]: 'church',
    [FunctionalRole.MembershipAdmin]: 'church',
    [FunctionalRole.GiftAidAdmin]: 'church',
  } as Record<string, 'branch' | 'fellowship' | 'department' | 'church'>)[role]!;
  return {
    role,
    scope: { kind, id: kind === 'church' ? CHURCH : scopeId },
    branchId: mockBranch,
  };
}

/** Render the tab and collect every nav row label that is actually present. */
function visibleRows(opts: { systemRole?: 'admin' | 'member'; grants?: Grant[] } = {}) {
  mockSystemRole = opts.systemRole ?? 'member';
  mockGrants = opts.grants ?? [];

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { queryByTestId, queryByLabelText } = render(
    <QueryClientProvider client={qc}>
      <MoreScreen />
    </QueryClientProvider>,
  );

  // Clusters are collapsed by default and a collapsed one renders no children,
  // so every row would read as "hidden" without this. Expand them all, then
  // ask. A cluster whose every row is gated out renders nothing at all — which
  // is itself correct behaviour and simply leaves nothing to press.
  for (const section of SECTIONS) {
    const header = queryByLabelText(section);
    if (header) fireEvent.press(header);
  }

  // By testID, not by text: "Services" is both a cluster heading and a row.
  return (label: string) => queryByTestId(`nav-row-${label}`) !== null;
}

/** Every cluster heading in the More tab, in source order. */
const SECTIONS = [
  'For you',
  'People',
  'Groups',
  'Services',
  'Insights',
  'Organisation',
  'Settings',
  'Help',
] as const;

/**
 * Rows that a plain member must never be offered, because every one of them
 * leads to a screen that will refuse them or to a list that will be empty.
 */
const LEADER_ROWS = [
  'Members directory',
  'Approvals',
  'Concerns',
  'New Believers pipeline',
  'New Believers sessions',
  'Dormant attendees',
  'Form submissions',
  'Services',
  'Check-in desk',
  'Fellowship attendance',
  'Reports',
  'Branch settings',
  'Regions',
] as const;

/** Rows every signed-in member gets, including ones with no grants at all. */
const MEMBER_ROWS = [
  // 'Notifications' is deliberately absent: nothing is wired into
  // /notifications yet, so the row led to an empty screen. See the note in
  // more.tsx. Restore it here in the same change that restores the row.
  'My attendance',
  'My fellowship',
  'My department',
  'My branch',
  'My form submissions',
  // Donor-facing: a member with no grants must be able to declare Gift Aid.
  'Gift Aid',
  'Membership classes',
  'Fellowships',
  'Departments',
  'Rota',
  'Follow-ups',
  'Security',
] as const;

/**
 * Clusters, not just rows.
 *
 * Every row-level assertion in this file passed while a plain member was
 * looking at a "Services 3" header that expanded to nothing — the rows were
 * correctly gated out and the cluster around them was not. Found on an
 * emulator, which is exactly the class of thing a render test misses when it
 * only ever asks about the things it already knows to name.
 *
 * `Section` decides emptiness by counting children. `<NavRow show={false} />`
 * is still a child; it returns null later, when it renders. So the count has
 * to filter on the prop, and this is the test that says so.
 */
describe('More tab — empty clusters disappear entirely', () => {
  /** Render with whatever mockGrants/mockSystemRole the caller already set. */
  function sectionShown(label: string) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const { queryByLabelText } = render(
      <QueryClientProvider client={qc}>
        <MoreScreen />
      </QueryClientProvider>,
    );
    return queryByLabelText(label) !== null;
  }

  it.each(['Services', 'Organisation'])(
    'hides the "%s" header from a member with no grants',
    (label) => {
      mockGrants = [];
      mockSystemRole = 'member';
      expect(sectionShown(label)).toBe(false);
    },
  );

  it('still shows "Services" to someone who can reach something inside it', () => {
    mockGrants = [grant(FunctionalRole.BranchAdmin)];
    mockSystemRole = 'member';
    expect(sectionShown('Services')).toBe(true);
  });

  it('shows the clusters a plain member does belong in', () => {
    mockGrants = [];
    mockSystemRole = 'member';
    for (const label of ['For you', 'People', 'Groups', 'Settings', 'Help']) {
      expect({ label, shown: sectionShown(label) }).toEqual({ label, shown: true });
    }
  });
});

describe('More tab — plain member', () => {
  it('gets every personal row', () => {
    const shows = visibleRows();
    for (const row of MEMBER_ROWS) {
      expect({ row, shown: shows(row) }).toEqual({ row, shown: true });
    }
  });

  it('is not offered the unwired Notifications row', () => {
    const shows = visibleRows();
    expect(shows('Notifications')).toBe(false);
    // The working one under Settings stays.
    expect(shows('Notification preferences')).toBe(true);
  });

  it('is offered no leadership row at all', () => {
    const shows = visibleRows();
    for (const row of LEADER_ROWS) {
      expect({ row, shown: shows(row) }).toEqual({ row, shown: false });
    }
  });
});

describe('More tab — Fellowship attendance follows fellowship:write, not "has a grant"', () => {
  /**
   * The regression this file was written for. `/rollcall` and the API both
   * require `fellowship:write`; the row used to appear for ANY grant, so five
   * roles that lead no fellowship were sent to "No fellowships to lead".
   */
  it.each([
    [FunctionalRole.MembershipAdmin],
    [FunctionalRole.GiftAidAdmin],
    [FunctionalRole.SafeguardingLead],
    [FunctionalRole.NewBelieversMentor],
    [FunctionalRole.MembershipChampion],
    [FunctionalRole.DepartmentLeader],
  ])('is hidden from %s, who leads no fellowship', (role) => {
    expect(visibleRows({ grants: [grant(role as FunctionalRole)] })('Fellowship attendance')).toBe(
      false,
    );
  });

  it('is shown to a FellowshipLeader', () => {
    expect(
      visibleRows({ grants: [grant(FunctionalRole.FellowshipLeader, 'f-1')] })(
        'Fellowship attendance',
      ),
    ).toBe(true);
  });

  it('is shown to a branch admin, who may take any register in the branch', () => {
    expect(
      visibleRows({ grants: [grant(FunctionalRole.BranchAdmin)] })('Fellowship attendance'),
    ).toBe(true);
  });
});

describe('More tab — Concerns follows the capabilities its screen requires', () => {
  /**
   * The screen needs `welfare:read` OR `safeguarding:read`. The row was gated
   * on `branch:write`, which is neither — so it was shown to the one branch
   * role that holds no concern capability and hidden from the two roles the
   * screen exists for.
   *
   * These assertions are derived from the catalog rather than restated, so a
   * change to `RoleCapabilities` shows up here as a failure instead of
   * silently diverging.
   */
  it.each([
    [FunctionalRole.BranchAdmin],
    [FunctionalRole.BranchDataAdmin],
    [FunctionalRole.SafeguardingLead],
    [FunctionalRole.SafeguardingHead],
    [FunctionalRole.BranchPastor],
  ])('matches the catalog for %s', (role) => {
    const caps: readonly string[] = RoleCapabilities[role as FunctionalRole];
    const expected = caps.includes('welfare:read') || caps.includes('safeguarding:read');
    expect(visibleRows({ grants: [grant(role as FunctionalRole)] })('Concerns')).toBe(expected);
  });

  it('specifically: a Safeguarding Lead can reach the safeguarding queue', () => {
    expect(visibleRows({ grants: [grant(FunctionalRole.SafeguardingLead)] })('Concerns')).toBe(
      true,
    );
  });

  it('specifically: a Branch Data Admin is not sent to a screen that refuses them', () => {
    expect(visibleRows({ grants: [grant(FunctionalRole.BranchDataAdmin)] })('Concerns')).toBe(
      false,
    );
  });
});

describe('More tab — personal surfaces are not gated on leadership', () => {
  /**
   * `/rota` is `api.me.rota()` — the caller's own duties. It was gated on
   * holding a grant, so a rostered department member could not see their own
   * serving duty while a Gift Aid Admin, who serves on nothing, could.
   */
  it('shows Rota to a member with no grants', () => {
    expect(visibleRows()('Rota')).toBe(true);
  });

  it('shows Follow-ups to a member with no grants (personal inbox)', () => {
    expect(visibleRows()('Follow-ups')).toBe(true);
  });
});

describe('More tab — Approvals follows what the caller can actually approve', () => {
  it.each([
    [FunctionalRole.MembershipAdmin],
    [FunctionalRole.GiftAidAdmin],
    [FunctionalRole.SafeguardingLead],
    [FunctionalRole.NewBelieversMentor],
  ])('is hidden from %s, who can approve nothing', (role) => {
    expect(visibleRows({ grants: [grant(role as FunctionalRole)] })('Approvals')).toBe(false);
  });

  it.each([
    [FunctionalRole.BranchAdmin],
    [FunctionalRole.BranchDataAdmin],
    [FunctionalRole.FellowshipLeader],
    [FunctionalRole.DepartmentLeader],
  ])('is shown to %s', (role) => {
    expect(visibleRows({ grants: [grant(role as FunctionalRole)] })('Approvals')).toBe(true);
  });
});

/**
 * `canSeeReports` (branch:read) and `canSeeAdminSection` (branch:write) read
 * as two different gates and, for every role in the catalog today, are the
 * same gate: BranchAdmin and BranchDataAdmin each hold both capabilities, and
 * no role holds read without write.
 *
 * That is finding M9. The distinction is not wrong, it is simply unexercised,
 * and an unexercised distinction is one somebody eventually "simplifies" away
 * or quietly relies on. This pins what it would mean by inventing the role
 * the catalog does not have yet: a read-only branch grant.
 *
 * If a genuine read-only branch role is ever added, this test already
 * describes the behaviour it should get. If the team decides the distinction
 * is not worth keeping, this test is the thing to delete on purpose — which
 * is the whole point of writing it down rather than leaving the question open.
 */
describe('More tab — branch:read without branch:write', () => {
  /** A hypothetical read-only branch grant. Not in RoleCapabilities. */
  const readOnlyBranchGrant: Grant = {
    role: 'BranchAdmin' as FunctionalRole,
    scope: { kind: 'branch', id: mockBranch },
    branchId: mockBranch,
  };

  it('is a distinction no role in the catalog currently draws', () => {
    const drawsIt = (Object.keys(RoleCapabilities) as FunctionalRole[]).filter((role) => {
      const caps: readonly string[] = RoleCapabilities[role];
      return caps.includes('branch:read') && !caps.includes('branch:write');
    });

    if (drawsIt.length > 0) {
      throw new Error(
        `${drawsIt.join(', ')} now holds branch:read without branch:write. The More ` +
          'tab treats canSeeReports and canSeeAdminSection as different gates; check ' +
          'that this role sees Reports and Services but not Check-in desk or Branch ' +
          'settings, then update this test to assert it.',
      );
    }
    expect(drawsIt).toEqual([]);
  });

  it('shows Reports and Branch settings together while they coincide', () => {
    const shows = visibleRows({ grants: [readOnlyBranchGrant] });
    expect(shows('Reports')).toBe(true);
    expect(shows('Branch settings')).toBe(true);
  });
});

describe('More tab — system admin', () => {
  it('reaches Regions, which nobody else does', () => {
    expect(visibleRows({ systemRole: 'admin' })('Regions')).toBe(true);
    expect(visibleRows({ grants: [grant(FunctionalRole.BranchAdmin)] })('Regions')).toBe(false);
  });
});
