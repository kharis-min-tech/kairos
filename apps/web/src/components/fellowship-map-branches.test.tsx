import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * The fellowship map used to carry a literal array of five branches copied
 * out of the developer seed: Kharis London Central, Kharis Manchester,
 * Kharis Accra, Kharis Kumasi and Kharis Freetown, each with invented
 * fellowships hung off it. It shipped.
 *
 * Against a real church that meant the map plotted those five and nothing
 * else, "find my nearest branch" answered with one of them, and the API's
 * own fellowships were joined to them by `branchName` — which matched
 * nothing, so each pin fell back to the invented list. A member at Reading
 * was told their nearest branch was in London.
 *
 * These tests pin the data source rather than the pixels: Mapbox needs a
 * token and a WebGL context, neither of which exists here, so the component
 * logs its warning and skips map creation while the overlay chrome still
 * renders. That chrome is enough, because the country picker is built from
 * the branches the API returned.
 */

let branchRows: Record<string, unknown>[] = [];
let branchesLoading = false;
let fellowshipRows: Record<string, unknown>[] = [];

const useBranchLocations = vi.fn(() => ({ data: branchRows, isLoading: branchesLoading }));
const useFellowshipsMap = vi.fn(() => ({ data: fellowshipRows }));

vi.mock('@/hooks/use-branches', () => ({ useBranchLocations: () => useBranchLocations() }));
vi.mock('@/hooks/use-fellowships', () => ({
  useFellowshipsMap: () => useFellowshipsMap(),
  useCreateJoinRequest: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'light' }) }));

import FellowshipMap from './fellowship-map';

const reading = {
  id: 'b-reading',
  branchName: 'Reading',
  branchType: 'Main',
  city: 'Reading',
  regionName: 'United Kingdom',
  country: 'United Kingdom',
  latitude: 51.4543,
  longitude: -0.9781,
};

const accra = {
  id: 'b-accra',
  branchName: 'Accra',
  branchType: 'Main',
  city: 'Accra',
  regionName: 'Ghana',
  country: 'Ghana',
  latitude: 5.6037,
  longitude: -0.187,
};

beforeEach(() => {
  branchRows = [reading, accra];
  branchesLoading = false;
  fellowshipRows = [];
});

async function openCountryList() {
  const user = userEvent.setup();
  await user.click(screen.getByPlaceholderText(/search country/i));
  return user;
}

describe('FellowshipMap — where its branches come from', () => {
  it('reads the church-wide branch locations endpoint, not the grant-filtered list', () => {
    render(<FellowshipMap />);
    expect(useBranchLocations).toHaveBeenCalled();
  });

  it('reads the church-wide fellowship map endpoint, not the paginated list', () => {
    render(<FellowshipMap />);
    // `useFellowships` is scoped to one branch for anyone without a branch
    // grant, so a member browsing for a group near them saw only their own.
    expect(useFellowshipsMap).toHaveBeenCalled();
  });

  it('offers the countries its branches are in', async () => {
    render(<FellowshipMap />);
    await openCountryList();

    expect(screen.getByRole('button', { name: 'United Kingdom' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Ghana' })).toBeDefined();
  });

  it('offers no country the church has no branch in', async () => {
    render(<FellowshipMap />);
    await openCountryList();

    // All four were hardcoded into the old picker and all four are empty.
    for (const absent of ['Germany', 'Canada', 'United States', 'Nigeria']) {
      expect(screen.queryByRole('button', { name: absent })).toBeNull();
    }
  });

  it('names no branch from the developer seed', () => {
    const { container } = render(<FellowshipMap />);
    const text = container.textContent ?? '';
    for (const seeded of ['Kumasi', 'Kharis London Central', 'Kharis Manchester', 'Kharis Freetown']) {
      expect(text).not.toContain(seeded);
    }
  });

  it('says so when no branch has been given a location', async () => {
    branchRows = [];
    render(<FellowshipMap />);

    expect(screen.getByText(/no branch has been given a location yet/i)).toBeDefined();
    await openCountryList();
    expect(screen.getByText(/no branch locations yet/i)).toBeDefined();
  });

  it('says it is loading rather than claiming the church has no branches', () => {
    branchRows = [];
    branchesLoading = true;
    render(<FellowshipMap />);

    expect(screen.getByText(/loading branches/i)).toBeDefined();
    expect(screen.queryByText(/no branch has been given a location yet/i)).toBeNull();
  });
});
