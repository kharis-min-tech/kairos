/**
 * The donor-facing Gift Aid screen.
 *
 * `GET/POST /api/gift-aid/me` and `POST /api/gift-aid/me/withdraw` existed for
 * a while with no screen on either client — only the admin register and the
 * public pre-rollout form were built. So a member who uses the app and not the
 * website could not make a declaration at all, which is 25% the charity does
 * not reclaim rather than a missing convenience.
 *
 * The two things HMRC cares about, asserted here because neither is obvious
 * from reading the component:
 *   - the tick box starts EMPTY (a pre-ticked box invalidates the declaration);
 *   - the wording is whatever the API served, never a string in this app.
 */
import { render, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import GiftAid from '../app/gift-aid';

const mockMe = jest.fn();
const mockText = jest.fn();
const mockDeclare = jest.fn();
const mockWithdraw = jest.fn();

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

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({
      user: { id: 'me', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com' },
      accessToken: null,
    }),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    giftAid: {
      me: (...a: unknown[]) => mockMe(...a),
      declarationText: (...a: unknown[]) => mockText(...a),
      declare: (...a: unknown[]) => mockDeclare(...a),
      withdraw: (...a: unknown[]) => mockWithdraw(...a),
    },
  },
}));

const SERVED_WORDING =
  'I want to Gift Aid this donation and any donations I make in the future or have made in the past 4 years to Kharis Christian Centre.';

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <GiftAid />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockText.mockResolvedValue({
    data: {
      charityName: 'Kharis Christian Centre',
      charityNumber: '1234567',
      wordingVersion: '2026-11-v1',
      coverageLabels: {},
      texts: { past_and_future: SERVED_WORDING, future: 'Future only wording.' },
      notes: 'You must pay enough UK tax to cover the amount reclaimed.',
    },
  });
});

describe('Gift Aid — a donor with no declaration', () => {
  it('offers to make one', async () => {
    mockMe.mockResolvedValue({ data: { active: null, history: [], canDeclare: true } });
    const { findByText } = renderScreen();

    await findByText('No declaration yet');
    await findByText('Make a Gift Aid declaration');
  });

  it('renders the wording the API served, not a copy held in the app', async () => {
    mockMe.mockResolvedValue({ data: { active: null, history: [], canDeclare: true } });
    const { findByText } = renderScreen();

    fireEvent.press(await findByText('Make a Gift Aid declaration'));
    await findByText(SERVED_WORDING);
  });

  it('starts with the tick box empty and refuses to submit until it is ticked', async () => {
    mockMe.mockResolvedValue({ data: { active: null, history: [], canDeclare: true } });
    const { findByText, getByText } = renderScreen();

    fireEvent.press(await findByText('Make a Gift Aid declaration'));

    // Name and email are prefilled from the signed-in member, so the only
    // thing deliberately left untouched here is the tick.
    fireEvent.press(getByText('Make my declaration'));
    // HMRC accepts a tick box only if it was not pre-ticked, so an untouched
    // form must not be submittable however complete the rest of it is.
    await findByText('Tick the box to make your Gift Aid declaration');
    expect(mockDeclare).not.toHaveBeenCalled();
  });
});

describe('Gift Aid — a donor with one in force', () => {
  const active = {
    id: 'ga-1',
    coverage: 'past_and_future',
    status: 'active',
    declaredAt: '2026-03-01T00:00:00.000Z',
    addressLine1: '1 Example Road',
    city: 'London',
    postcode: 'E1 6AN',
  };

  it('shows it, and offers an update rather than an edit', async () => {
    mockMe.mockResolvedValue({ data: { active, history: [], canDeclare: false } });
    const { findByText } = renderScreen();

    await findByText('Declaration in force');
    await findByText('Update my details');
    // HMRC 3.30.1: changing what a declaration covers is cancel-and-remake.
    await findByText(/does not allow a declaration to be edited in place/i);
  });

  it('lets the donor cancel it', async () => {
    mockMe.mockResolvedValue({ data: { active, history: [], canDeclare: false } });
    const { findByText } = renderScreen();

    await findByText('Cancel my declaration');
  });
});
