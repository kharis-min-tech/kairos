import { render, screen, waitFor } from '@testing-library/react-native';
// A real QueryClient: the screen's own `membership/me` query drives the card.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MembershipScreen from '../app/membership/index';

/**
 * The member's own membership card, when the enrolment has ended.
 *
 * ── Why this file exists ──────────────────────────────────────────────────
 *
 * `membership/me` used to return the caller's most recent enrolment of ANY
 * status in its `enrollment` field, and this screen — like the web one —
 * reads that field as "the class you are in". A member whose admin had
 * removed her from a cohort went on seeing "Your progress … In progress",
 * with the unmet requirements listed under it, every time she opened the
 * screen. Her admin's roster was correct throughout, so only she could see
 * it, and it ran for three months.
 *
 * The screen had no test of any kind at the time. The API's withdrawal path
 * did have tests, four of them, and all four passed: they asserted on the
 * row the withdrawal wrote, which was always right. Nothing asked what the
 * member was shown next, because that question spans the API and the client
 * and so belonged to neither. It belongs here.
 *
 * An ended enrolment now arrives in its own `endedEnrollment` field carrying
 * no readiness, so `if (mine.enrollment)` above cannot render it at all.
 */

const mockMe = jest.fn();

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
  return {
    ChevronLeft: icon,
    ChevronRight: icon,
    GraduationCap: icon,
    CalendarDays: icon,
    Users: icon,
    CheckCircle2: icon,
    Clock: icon,
    ListChecks: icon,
    Plus: icon,
  };
});

// A plain member: no cohort list, no champion panel, just her own card.
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ has: () => false }),
}));

jest.mock('@/lib/alert', () => ({ alert: jest.fn() }));

jest.mock('@/lib/api-client', () => ({
  api: {
    membership: {
      me: () => mockMe(),
      cohorts: { list: jest.fn() },
      branchView: jest.fn(),
    },
  },
}));

/** The shape `GET /api/membership/me` returns, with the case under test. */
function me(overrides: Record<string, unknown>) {
  return {
    data: {
      enrollment: null,
      endedEnrollment: null,
      readiness: null,
      interest: null,
      confirmed: false,
      confirmedAt: null,
      ...overrides,
    },
  };
}

const withdrawn = {
  cohortId: 'c1',
  cohortName: 'Autumn 2026',
  status: 'withdrawn' as const,
  withdrawnReason: 'stopped_attending' as const,
  endedAt: '2026-12-07',
};

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MembershipScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the member\'s own card once the enrolment has ended', () => {
  it('does not show progress for a class she is no longer in', async () => {
    mockMe.mockResolvedValue(me({ endedEnrollment: withdrawn }));
    renderScreen();

    await waitFor(() => {
      expect(screen.queryByText(/in progress/i)).toBeNull();
    });
    expect(screen.queryByText('Your progress')).toBeNull();
  });

  it('tells her she is no longer in it, rather than showing nothing at all', async () => {
    mockMe.mockResolvedValue(me({ endedEnrollment: withdrawn }));
    renderScreen();

    // Named, so she can tell this from a glitch and knows which class.
    expect(await screen.findByText(/You are no longer in Autumn 2026/)).toBeTruthy();
    expect(screen.getByText(/Speak to a membership admin/)).toBeTruthy();
  });

  it('tells a deferred member she was moved on', async () => {
    mockMe.mockResolvedValue(
      me({
        endedEnrollment: {
          ...withdrawn,
          status: 'deferred' as const,
          withdrawnReason: 'deferred_to_next' as const,
        },
      }),
    );
    renderScreen();

    expect(await screen.findByText(/moved to a later class/i)).toBeTruthy();
  });

  it('still shows progress while she is actually enrolled', async () => {
    mockMe.mockResolvedValue(
      me({
        enrollment: { cohortName: 'Autumn 2026' },
        readiness: {
          eligible: false,
          outstanding: ['Has not attended the induction ceremony'],
        },
      }),
    );
    renderScreen();

    // The fix must not have blanked the live case on its way past.
    expect(await screen.findByText(/in progress/i)).toBeTruthy();
    expect(
      screen.getByText(/Has not attended the induction ceremony/),
    ).toBeTruthy();
  });
});
