import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createApiClient } from './api';

/**
 * The guardian routes were live, gated and audited on the API, and unreachable
 * from either client because this namespace did not exist. So the safeguarding
 * page listed children with no guardian and offered no way to attach one, and
 * the parents' screen told people to ask their branch admin, who had no screen
 * to do it on.
 *
 * Asserted against the real client rather than a hook's mock. The whole defect
 * was an absent method, which no mock would have caught: a stubbed hook is
 * perfectly happy calling something that is not there until it runs.
 */
describe('members.guardians', () => {
  const api = createApiClient('http://localhost');
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // `text()`, not `json()`: the client reads the body as text first so a
    // proxy's HTML error page produces a readable message rather than
    // "Unexpected character N".
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ success: true, data: [] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The URL the last call went to. */
  const calledUrl = () => String(fetchMock.mock.calls[0]![0]);
  const calledInit = () => fetchMock.mock.calls[0]![1] as RequestInit;

  it('offers all three operations', () => {
    expect(typeof api.members.guardians.list).toBe('function');
    expect(typeof api.members.guardians.attach).toBe('function');
    expect(typeof api.members.guardians.detach).toBe('function');
  });

  it('reads a member guardians from the member path', async () => {
    await api.members.guardians.list('child-1');
    expect(calledUrl()).toBe('http://localhost/api/members/child-1/guardians');
    expect(calledInit().method ?? 'GET').toBe('GET');
  });

  it('attaches by posting the guardian id to the same path', async () => {
    await api.members.guardians.attach('child-1', {
      guardianMemberId: 'adult-9',
      relationship: 'Mother',
    });
    expect(calledUrl()).toBe('http://localhost/api/members/child-1/guardians');
    expect(calledInit().method).toBe('POST');
    expect(JSON.parse(String(calledInit().body))).toEqual({
      guardianMemberId: 'adult-9',
      relationship: 'Mother',
    });
  });

  /**
   * Keyed by the GUARDIAN's member id, not the link id. Getting this the other
   * way round would 404 on every removal, and a 404 on a detach reads to the
   * user as "that guardian is already gone", which is the opposite of true.
   */
  it('detaches by the guardian member id, as the second path segment', async () => {
    await api.members.guardians.detach('child-1', 'adult-9');
    expect(calledUrl()).toBe('http://localhost/api/members/child-1/guardians/adult-9');
    expect(calledInit().method).toBe('DELETE');
  });

  it('escapes both ids rather than pasting them into the path', async () => {
    await api.members.guardians.detach('child/1', 'adult 9');
    expect(calledUrl()).toBe('http://localhost/api/members/child%2F1/guardians/adult%209');
  });
});
