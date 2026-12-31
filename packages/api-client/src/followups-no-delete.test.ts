import { describe, it, expect } from 'vitest';
import { createApiClient } from './api';

/**
 * Follow-ups are corrected, never destroyed. Decided 12/12/2026.
 *
 * Asserted against the real client rather than a hook's mock, because a mock
 * that still declares `delete` proves only that the mock is stale. The API
 * routes were removed in the same change, so a client method reaching for one
 * would 404.
 */
describe('follow-ups cannot be deleted', () => {
  const api = createApiClient('http://localhost');

  it('the fellowship client offers no delete', () => {
    expect('delete' in api.fellowships.followups).toBe(false);
  });

  it('the department client offers no delete', () => {
    expect('delete' in api.departments.followups).toBe(false);
  });

  it('but both offer update, which is the correction path', () => {
    expect(typeof api.fellowships.followups.update).toBe('function');
    expect(typeof api.departments.followups.update).toBe('function');
  });

  it('and the branch context has one too, which it never had before', () => {
    // The gap docs/security/data-retention.md flagged: a branch-context
    // follow-up, where a branch-level safeguarding concern lives, could not be
    // touched through the API at all.
    expect(typeof api.followups.updateBranchFollowup).toBe('function');
  });
});
