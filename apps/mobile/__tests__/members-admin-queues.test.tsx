import { render, screen, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MembersAdmin from '../app/members/admin';

/**
 * The three admin queues: sign-ups awaiting approval, minors with no active
 * guardian, and dormant child shells awaiting a safeguarding decision.
 *
 * ── Why this file exists ─────────────────────────────────────────────────
 *
 * All three rendered whole. The approval tab asked for 200 and stopped, and
 * the two safeguarding tabs came off endpoints with no bound at all, so a
 * branch that had never worked a queue got every row of it and a branch with
 * more than 200 waiting sign-ups could not reach the rest from this screen.
 *
 * Neither failure looked like one. There was no total anywhere on the screen,
 * so a screenful of children with no guardian read as the whole list whether
 * it was or not, which is the wrong way round for a safeguarding queue: the
 * number you most need is how many are left.
 */

// `mock`-prefixed, which is the only form jest.mock factories may close over.
const mockListMembers = jest.fn();
const mockListUnguarded = jest.fn();
const mockListDormant = jest.fn();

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
  const icon = () => React.createElement(View);
  return { ChevronLeft: icon, Check: icon, X: icon, ShieldAlert: icon };
});

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: 'admin', has: () => true }),
  useRequireCapability: () => undefined,
}));

jest.mock('@/lib/alert', () => ({ alert: { info: jest.fn() } }));

jest.mock('@/lib/api-client', () => ({
  api: {
    members: {
      list: (...args: unknown[]) => mockListMembers(...args),
      listUnguardedMinors: (...args: unknown[]) => mockListUnguarded(...args),
      listDormantMinors: (...args: unknown[]) => mockListDormant(...args),
      approve: jest.fn(),
      reviewMinor: jest.fn(),
    },
  },
}));

const page = (data: unknown[], total: number, limit = 50) => ({
  data: { data, meta: { page: 1, limit, total, totalPages: Math.ceil(total / limit) || 1 } },
});

const signup = {
  id: 'm-1',
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada@example.com',
  homeBranchId: 'b-1',
  branchName: 'Brixton',
};

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <MembersAdmin />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockListMembers.mockResolvedValue(page([signup], 1));
  mockListUnguarded.mockResolvedValue(page([], 0));
  mockListDormant.mockResolvedValue(page([], 0));
});

describe('the members admin queues', () => {
  it('asks for a page rather than the first two hundred sign-ups', async () => {
    renderScreen();
    expect(await screen.findByText('Ada Obi')).toBeTruthy();

    expect(mockListMembers).toHaveBeenCalledWith({
      approvalStatus: 'pending',
      page: 1,
      limit: 50,
    });
  });

  /**
   * The number that was missing. A queue of 412 showed 200 rows and said
   * nothing, so the count line is the part of this change that a user sees.
   */
  it('says how many sign-ups are waiting, not how many are loaded', async () => {
    mockListMembers.mockResolvedValue(page([signup], 412));
    renderScreen();

    expect(await screen.findByText('Showing 1 of 412 sign-ups')).toBeTruthy();
    expect(screen.getByText('Load more')).toBeTruthy();
  });

  it('offers no load-more when the queue fits on one page', async () => {
    renderScreen();
    expect(await screen.findByText('Ada Obi')).toBeTruthy();
    expect(screen.queryByText('Load more')).toBeNull();
    expect(screen.queryByText(/Showing 1 of 1 sign-ups/)).toBeNull();
  });

  /**
   * The safeguarding tabs are fetched only when opened, so the approval tab
   * alone must not pull them. Checked here because the queries are now
   * `usePagedQuery` and `enabled` is easy to drop in that move.
   */
  it('does not fetch the safeguarding queues until their tab is opened', async () => {
    renderScreen();
    expect(await screen.findByText('Ada Obi')).toBeTruthy();

    expect(mockListUnguarded).not.toHaveBeenCalled();
    expect(mockListDormant).not.toHaveBeenCalled();
  });

  /**
   * Both safeguarding tabs printed a child's date of birth as the raw
   * `YYYY-MM-DD` the API sends, on the one screen in the app whose whole
   * subject is children's records. The screen already imported
   * `formatShortDate` and already used it two lines away for `createdAt`, so
   * this was an omission rather than a decision.
   *
   * The P2-A dates survey could not have found it: that swept for
   * `toLocaleDateString` calls given the wrong locale, and a raw ISO string
   * printed with no formatter at all is invisible to the same grep.
   */
  it.each([
    ['unguarded', 'Unguarded minors'],
    ['dormant', 'Dormant minors'],
  ])('shows a date of birth in UK order on the %s tab', async (which, tabLabel) => {
    const child = {
      id: 'c-1',
      firstName: 'Zoe',
      lastName: 'Bello',
      branchName: 'Brixton',
      dateOfBirth: '2015-01-02',
      guardianStatus: 'none',
      createdAt: '2026-11-01T10:00:00.000Z',
      lastReviewedAt: null,
    };
    const target = which === 'unguarded' ? mockListUnguarded : mockListDormant;
    target.mockResolvedValue(page([child], 1));

    renderScreen();
    fireEvent.press(await screen.findByText(tabLabel));

    expect(await screen.findByText(/02\/01\/2015/)).toBeTruthy();
    // 02/01 and 01/02 are both real dates, so the ISO form has to be gone as
    // well as the UK form present, or nothing about the ORDER is proved.
    expect(screen.queryByText(/2015-01-02/)).toBeNull();
  });
});
