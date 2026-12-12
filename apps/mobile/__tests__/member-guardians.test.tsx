/**
 * Guardians on the mobile member screen.
 *
 * ── Why this file exists ─────────────────────────────────────────────────
 *
 * The routes to attach and remove a guardian were live, gated and audited,
 * and unreachable from this app: there was no client method for them at all.
 * So `components/my-children.tsx` told parents "To correct one or add a second
 * guardian, ask your branch admin", and the branch admin had no screen to do
 * it on. This screen is that screen.
 *
 * The distinction the section has to make legible, because the two were
 * routinely conflated:
 *
 *   * A GUARDIAN is an account. The link hands that adult the child's record
 *     and their health details, so the person must be a member here.
 *   * An EMERGENCY CONTACT is three plain fields on the child's own record.
 *     No login, no access, just somebody to ring, which is the right home for
 *     a parent who worships at another church.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockGet = jest.fn();
const mockGuardiansList = jest.fn();
const mockGuardiansAttach = jest.fn();
const mockGuardiansDetach = jest.fn();
const mockMembersList = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'child-1' }),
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
  alert: { confirm: jest.fn(async () => true), info: jest.fn() },
}));
import { alert } from '@/lib/alert';

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { id: 'sg-1', systemRole: 'member' }, accessToken: null }),
}));

/**
 * Which safeguarding halves this caller holds, over `b-1` only.
 *
 * Both by default. Overridable so the read-only case is observable: no role
 * carries read without write today, but the screen must not be the thing
 * relying on that, and an offered action the API refuses is worse than none.
 */
let mockCaps = ['safeguarding:read', 'safeguarding:write'];

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({
    systemRole: 'member' as const,
    grants: [],
    grantsOf: () => [],
    has: (cap: string, scope?: { kind: string; id: string }) => {
      if (!mockCaps.includes(cap)) return false;
      // Held over the child's branch only, so "my branch and no further" is
      // observable rather than assumed.
      if (scope?.kind === 'branch') return scope.id === 'b-1';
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
      list: (...a: unknown[]) => mockMembersList(...a),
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
      guardians: {
        list: (...a: unknown[]) => mockGuardiansList(...a),
        attach: (...a: unknown[]) => mockGuardiansAttach(...a),
        detach: (...a: unknown[]) => mockGuardiansDetach(...a),
      },
    },
    fellowships: { list: jest.fn(async () => ({ data: { data: [] } })) },
    departments: { list: jest.fn(async () => ({ data: { data: [] } })) },
    branches: { listWritable: jest.fn(async () => ({ data: [] })) },
    forms: { memberSearch: jest.fn(async () => ({ data: [] })) },
  },
}));

import MemberDetail from '../app/members/[id]';

const child = {
  id: 'child-1',
  firstName: 'Lily',
  lastName: 'Thompson',
  email: null,
  homeBranchId: 'b-1',
  branchName: 'London Central',
  isActive: true,
  approvalStatus: 'approved',
  systemRole: 'member',
  memberType: 'child',
  isMinor: true,
  redacted: false,
};

const emma = {
  id: 'link-1',
  memberId: 'child-1',
  guardianMemberId: 'adult-9',
  guardianFirstName: 'Emma',
  guardianLastName: 'Thompson',
  guardianPhotoUrl: null,
  guardianBranchName: 'Bristol',
  guardianIsActive: true,
  relationship: 'Mother',
  isPrimary: true,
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
  mockCaps = ['safeguarding:read', 'safeguarding:write'];
  mockGet.mockResolvedValue({ data: child });
  mockGuardiansList.mockResolvedValue({ data: [emma] });
  mockGuardiansAttach.mockResolvedValue({ data: emma });
  mockGuardiansDetach.mockResolvedValue({ data: { id: 'link-1' } });
  mockMembersList.mockResolvedValue({ data: { data: [] } });
  (alert.confirm as jest.Mock).mockResolvedValue(true);
});

describe('guardians on the member screen', () => {
  it('lists who holds the record, with the relationship and their branch', async () => {
    renderScreen();

    expect(await screen.findByText(/Emma Thompson · Mother/)).toBeTruthy();
    // The branch is shown because a guardian link is branch-independent: Emma
    // attends Bristol and holds a child at London Central, which is correct
    // and would be baffling with no branch on the row.
    expect(screen.getByText('Bristol')).toBeTruthy();
  });

  it('does not ask for guardians on an adult record', async () => {
    mockGet.mockResolvedValue({
      data: { ...child, firstName: 'Grace', isMinor: false, memberType: 'member' },
    });
    renderScreen();

    // Wait for the record to be ON SCREEN before asserting the absence.
    // Waiting only for `members.get` to have been called proved nothing: the
    // guardians query had not had a turn yet either, so the assertion passed
    // whether or not it was gated. The mutation that enabled it for everybody
    // survived exactly that way.
    // The name appears twice, in the header and the hero, so this takes the
    // first rather than asserting a single match.
    expect((await screen.findAllByText(/Grace Thompson/)).length).toBeGreaterThan(0);
    expect(mockGuardiansList).not.toHaveBeenCalled();
  });

  /**
   * The empty state names the other way to make a child reachable, because the
   * commonest reason nobody is listed is a parent who can never hold an
   * account here. Saying only "no guardians" sends the reader looking for one.
   */
  it('points at the emergency contact when nobody holds the record', async () => {
    mockGuardiansList.mockResolvedValue({ data: [] });
    renderScreen();

    expect(await screen.findByText(/put a name and number on the emergency contact/)).toBeTruthy();
  });

  it('says so when a listed guardian has been deactivated', async () => {
    mockGuardiansList.mockResolvedValue({ data: [{ ...emma, guardianIsActive: false }] });
    renderScreen();

    expect(await screen.findByText(/this link reaches nobody/)).toBeTruthy();
  });

  /**
   * Removal REVOKES access rather than tidying a list, so the confirmation
   * names the consequence. It also has to pass the GUARDIAN's member id: the
   * route is keyed on that, and sending the child's would 404, which reads to
   * the user as "already gone".
   */
  it('names what removal revokes, then removes by the guardian id', async () => {
    renderScreen();
    const row = await screen.findByText(/Emma Thompson · Mother/);

    fireEvent(row, 'longPress');

    await waitFor(() => expect(alert.confirm).toHaveBeenCalled());
    const cfg = (alert.confirm as jest.Mock).mock.calls[0]![0];
    expect(cfg.title).toMatch(/Remove Emma Thompson/);
    expect(cfg.message).toMatch(/lose access/);
    expect(cfg.message).toMatch(/health details/);
    expect(cfg.destructive).toBe(true);

    await waitFor(() => expect(mockGuardiansDetach).toHaveBeenCalledWith('child-1', 'adult-9'));
  });

  it('removes nothing when the confirmation is declined', async () => {
    (alert.confirm as jest.Mock).mockResolvedValue(false);
    renderScreen();
    const row = await screen.findByText(/Emma Thompson · Mother/);

    fireEvent(row, 'longPress');

    await waitFor(() => expect(alert.confirm).toHaveBeenCalled());
    expect(mockGuardiansDetach).not.toHaveBeenCalled();
  });

  /**
   * Gated on the WRITE half, not on being able to see the list. The reader
   * still sees who holds the record; losing the list along with the buttons
   * would be worse.
   */
  it('hides both actions from a reader who holds only safeguarding read', async () => {
    mockCaps = ['safeguarding:read'];
    renderScreen();

    expect(await screen.findByText(/Emma Thompson · Mother/)).toBeTruthy();
    expect(screen.queryByLabelText('Attach guardian')).toBeNull();
    expect(screen.queryByText(/Long-press a guardian/)).toBeNull();
  });

  it('offers the attach control to a holder of safeguarding write', async () => {
    renderScreen();
    await screen.findByText(/Emma Thompson · Mother/);

    expect(screen.getByLabelText('Attach guardian')).toBeTruthy();
    expect(screen.getByText(/Long-press a guardian/)).toBeTruthy();
  });

  /**
   * The whole flow: pick somebody, say what they are to the child, attach.
   *
   * The relationship is asked for after the person is picked rather than
   * alongside, because the picker is a search and this is one short answer
   * about somebody already chosen.
   */
  it('attaches the picked member with the relationship typed', async () => {
    mockMembersList.mockResolvedValue({
      data: {
        data: [
          {
            id: 'adult-7',
            firstName: 'Joseph',
            lastName: 'Thompson',
            phone: '07700900123',
            photoUrl: null,
            email: 'joseph@example.com',
            branchName: 'Bristol',
            redacted: false,
          },
        ],
      },
    });
    renderScreen();
    await screen.findByText(/Emma Thompson · Mother/);

    fireEvent.press(screen.getByLabelText('Attach guardian'));
    fireEvent.press(await screen.findByText('Joseph Thompson'));

    // The relationship step, naming the person just picked.
    const field = await screen.findByPlaceholderText('Mother, Father, Grandparent, Carer');
    fireEvent.changeText(field, 'Father');
    fireEvent.press(screen.getByText('Attach guardian'));

    await waitFor(() =>
      expect(mockGuardiansAttach).toHaveBeenCalledWith('child-1', {
        guardianMemberId: 'adult-7',
        relationship: 'Father',
      }),
    );
  });

  /**
   * The relationship is optional on the API and an unknown one must not stop a
   * child being given a guardian, so a blank field sends no key at all rather
   * than an empty string.
   */
  it('attaches with no relationship key when the field is left blank', async () => {
    mockMembersList.mockResolvedValue({
      data: {
        data: [
          {
            id: 'adult-7',
            firstName: 'Joseph',
            lastName: 'Thompson',
            phone: null,
            photoUrl: null,
            email: null,
            branchName: 'Bristol',
            redacted: false,
          },
        ],
      },
    });
    renderScreen();
    await screen.findByText(/Emma Thompson · Mother/);

    fireEvent.press(screen.getByLabelText('Attach guardian'));
    fireEvent.press(await screen.findByText('Joseph Thompson'));
    await screen.findByPlaceholderText('Mother, Father, Grandparent, Carer');
    fireEvent.press(screen.getByText('Attach guardian'));

    await waitFor(() =>
      expect(mockGuardiansAttach).toHaveBeenCalledWith('child-1', {
        guardianMemberId: 'adult-7',
      }),
    );
  });

  /**
   * Somebody who already holds this child is not offered again. Attaching a
   * second time is a conflict on the API, and the error would read as a bug
   * rather than as "they already have it".
   */
  it('leaves an existing guardian out of the picker', async () => {
    // Two results: the adult who already holds the child, and one who does
    // not. The second is the anchor: waiting for THEM proves the result list
    // has rendered, so the absence of the first means filtered out rather than
    // not yet drawn. Waiting on the search call alone proved neither, and the
    // mutation that stopped excluding survived on that.
    mockMembersList.mockResolvedValue({
      data: {
        data: [
          {
            id: 'adult-9',
            firstName: 'Emma',
            lastName: 'Thompson',
            phone: null,
            photoUrl: null,
            email: null,
            branchName: 'Bristol',
            redacted: false,
          },
          {
            id: 'adult-7',
            firstName: 'Joseph',
            lastName: 'Thompson',
            phone: null,
            photoUrl: null,
            email: null,
            branchName: 'Bristol',
            redacted: false,
          },
        ],
      },
    });
    renderScreen();
    await screen.findByText(/Emma Thompson · Mother/);

    fireEvent.press(screen.getByLabelText('Attach guardian'));

    expect(await screen.findByText('Joseph Thompson')).toBeTruthy();
    expect(screen.queryByText('Emma Thompson')).toBeNull();
  });

  /**
   * The picker searches every branch the caller's grants reach, with no
   * `branchId`. A guardian link is branch-independent by design, because a
   * parent who attends another branch must still reach their own child, so
   * scoping this search to the child's branch would hide the right answer.
   * Emma attending Bristol while holding a London Central child is exactly
   * that case.
   */
  it('searches beyond the child branch when picking a guardian', async () => {
    renderScreen();
    await screen.findByText(/Emma Thompson · Mother/);

    fireEvent.press(screen.getByLabelText('Attach guardian'));

    await waitFor(() => expect(mockMembersList).toHaveBeenCalled());
    const params = mockMembersList.mock.calls[0]![0] as Record<string, unknown>;
    expect(params['branchId']).toBeUndefined();
  });
});
