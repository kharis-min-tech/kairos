import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import {
  useMembers,
  useMember,
  useMyProfile,
  useUpdateMember,
  useApproveMember,
  useDeactivateMember,
  useCreateMember,
  useMemberRoles,
  useAssignRole,
  useRemoveRole,
  useMemberHealthRecord,
  useUpsertMemberHealthRecord,
  useUnguardedMinors,
  useMemberGuardians,
  useAttachGuardian,
  useDetachGuardian,
} from './use-members';

vi.mock('@/lib/api', () => ({
  api: {
    members: {
      list: vi.fn(),
      get: vi.fn(),
      me: vi.fn(),
      update: vi.fn(),
      approve: vi.fn(),
      deactivate: vi.fn(),
      create: vi.fn(),
      getHealthRecord: vi.fn(),
      upsertHealthRecord: vi.fn(),
      listUnguardedMinors: vi.fn(),
      guardians: {
        list: vi.fn(),
        attach: vi.fn(),
        detach: vi.fn(),
      },
      roles: {
        list: vi.fn(),
        assign: vi.fn(),
        remove: vi.fn(),
      },
    },
  },
}));

import { api } from '@/lib/api';

const mockMember = {
  id: 'member-1',
  firstName: 'John',
  lastName: 'Doe',
  email: 'john@example.com',
  homeBranchId: 'branch-1',
  isActive: true,
  approvalStatus: 'approved',
  systemRole: 'member',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockPaginated = {
  items: [mockMember],
  total: 1,
  page: 1,
  limit: 20,
  totalPages: 1,
};

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── useMembers ─────────────────────────────────────────────

describe('useMembers', () => {
  it('calls api.members.list and returns data', async () => {
    vi.mocked(api.members.list).mockResolvedValue({ data: mockPaginated } as never);

    const { result } = renderHook(() => useMembers(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.list).toHaveBeenCalledWith(undefined);
    expect(result.current.data).toEqual(mockPaginated);
  });

  it('passes params to api.members.list', async () => {
    vi.mocked(api.members.list).mockResolvedValue({ data: mockPaginated } as never);
    const params = { page: 2, limit: 10, search: 'John' };

    const { result } = renderHook(() => useMembers(params), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.list).toHaveBeenCalledWith(params);
  });
});

// ── useMember ──────────────────────────────────────────────

describe('useMember', () => {
  it('calls api.members.get with id', async () => {
    vi.mocked(api.members.get).mockResolvedValue({ data: mockMember } as never);

    const { result } = renderHook(() => useMember('member-1'), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.get).toHaveBeenCalledWith('member-1');
    expect(result.current.data).toEqual(mockMember);
  });

  it('does not fetch when id is empty', () => {
    const { result } = renderHook(() => useMember(''), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe('idle');
  });
});

// ── useMyProfile ───────────────────────────────────────────

describe('useMyProfile', () => {
  it('calls api.members.me', async () => {
    vi.mocked(api.members.me).mockResolvedValue({ data: mockMember } as never);

    const { result } = renderHook(() => useMyProfile(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.me).toHaveBeenCalled();
    expect(result.current.data).toEqual(mockMember);
  });
});

// ── useUpdateMember ────────────────────────────────────────

describe('useUpdateMember', () => {
  it('calls api.members.update with id and data', async () => {
    vi.mocked(api.members.update).mockResolvedValue({ data: mockMember } as never);

    const { result } = renderHook(() => useUpdateMember(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ id: 'member-1', data: { firstName: 'Jane' } });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.update).toHaveBeenCalledWith('member-1', { firstName: 'Jane' });
  });

  it('surfaces error on rejection', async () => {
    vi.mocked(api.members.update).mockRejectedValue(new Error('Not found'));

    const { result } = renderHook(() => useUpdateMember(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ id: 'bad-id', data: { firstName: 'X' } });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Not found');
  });
});

// ── useApproveMember ───────────────────────────────────────

describe('useApproveMember', () => {
  it('calls api.members.approve with id and data', async () => {
    vi.mocked(api.members.approve).mockResolvedValue({ data: mockMember } as never);

    const { result } = renderHook(() => useApproveMember(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ id: 'member-1', data: { status: 'approved' } as never });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.approve).toHaveBeenCalledWith('member-1', { status: 'approved' });
  });
});

// ── useDeactivateMember ────────────────────────────────────

describe('useDeactivateMember', () => {
  it('calls api.members.deactivate with id', async () => {
    vi.mocked(api.members.deactivate).mockResolvedValue(undefined as never);

    const { result } = renderHook(() => useDeactivateMember(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate('member-1');
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.deactivate).toHaveBeenCalledWith('member-1');
  });
});

// ── useCreateMember ────────────────────────────────────────

describe('useCreateMember', () => {
  it('calls api.members.create with data', async () => {
    const newMember = { firstName: 'New', lastName: 'Member', email: 'new@test.com', branchId: 'branch-1' };
    vi.mocked(api.members.create).mockResolvedValue({ data: { ...mockMember, ...newMember } } as never);

    const { result } = renderHook(() => useCreateMember(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate(newMember as never);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.create).toHaveBeenCalledWith(newMember);
  });

  it('surfaces error on rejection', async () => {
    vi.mocked(api.members.create).mockRejectedValue(new Error('Email already exists'));

    const { result } = renderHook(() => useCreateMember(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ firstName: 'X', lastName: 'Y', email: 'dup@test.com', branchId: 'b1' } as never);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Email already exists');
  });
});

// ── useMemberRoles ─────────────────────────────────────────

describe('useMemberRoles', () => {
  it('calls api.members.roles.list with memberId', async () => {
    const mockRoles = [{ id: 'r1', roleName: 'Usher', branchId: 'branch-1' }];
    vi.mocked(api.members.roles.list).mockResolvedValue({ data: mockRoles } as never);

    const { result } = renderHook(() => useMemberRoles('member-1'), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.roles.list).toHaveBeenCalledWith('member-1');
    expect(result.current.data).toEqual(mockRoles);
  });

  it('does not fetch when memberId is empty', () => {
    const { result } = renderHook(() => useMemberRoles(''), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe('idle');
  });
});

// ── useAssignRole ──────────────────────────────────────────

describe('useAssignRole', () => {
  it('calls api.members.roles.assign with memberId and data', async () => {
    const mockRole = { id: 'mr1', memberId: 'member-1', roleId: 'role-1', branchId: 'branch-1' };
    vi.mocked(api.members.roles.assign).mockResolvedValue({ data: mockRole } as never);

    const { result } = renderHook(() => useAssignRole(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ memberId: 'member-1', data: { roleId: 'role-1', branchId: 'branch-1' } });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.roles.assign).toHaveBeenCalledWith('member-1', { roleId: 'role-1', branchId: 'branch-1' });
  });
});

// ── useRemoveRole ──────────────────────────────────────────

describe('useRemoveRole', () => {
  it('calls api.members.roles.remove with memberId and roleAssignmentId', async () => {
    vi.mocked(api.members.roles.remove).mockResolvedValue(undefined as never);

    const { result } = renderHook(() => useRemoveRole(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ memberId: 'member-1', roleAssignmentId: 'mr1' });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.roles.remove).toHaveBeenCalledWith('member-1', 'mr1');
  });
});

// ── useMemberHealthRecord ──────────────────────────────────

const mockHealthRecord = {
  id: 'hr-1',
  memberId: 'member-1',
  branchId: 'branch-1',
  medicalConditions: 'Asthma',
  allergies: 'Peanuts',
  medications: null,
  dietaryNeeds: null,
  additionalNotes: null,
  photoMediaConsent: true,
  medicalTreatmentConsent: false,
  dataProcessingConsent: null,
  consentRecordedBy: 'admin-1',
  consentDate: '2026-05-01',
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('useMemberHealthRecord', () => {
  it('uses query key ["members", id, "health-record"] and returns res.data', async () => {
    vi.mocked(api.members.getHealthRecord).mockResolvedValue({ data: mockHealthRecord } as never);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { result } = renderHook(() => useMemberHealthRecord('member-1', true), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.getHealthRecord).toHaveBeenCalledWith('member-1');
    expect(result.current.data).toEqual(mockHealthRecord);
    expect(qc.getQueryData(['members', 'member-1', 'health-record'])).toEqual(mockHealthRecord);
  });

  it('returns null data when there is no record', async () => {
    vi.mocked(api.members.getHealthRecord).mockResolvedValue({ data: null } as never);

    const { result } = renderHook(() => useMemberHealthRecord('member-1', true), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('does not fetch when enabled is false (redacted / no access)', () => {
    const { result } = renderHook(() => useMemberHealthRecord('member-1', false), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe('idle');
    expect(api.members.getHealthRecord).not.toHaveBeenCalled();
  });

  it('does not fetch when id is empty', () => {
    const { result } = renderHook(() => useMemberHealthRecord('', true), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe('idle');
  });
});

// ── useUpsertMemberHealthRecord ────────────────────────────

describe('useUpsertMemberHealthRecord', () => {
  it('calls api.members.upsertHealthRecord with id and the tri-state payload', async () => {
    vi.mocked(api.members.upsertHealthRecord).mockResolvedValue({ data: mockHealthRecord } as never);

    const { result } = renderHook(() => useUpsertMemberHealthRecord('member-1'), { wrapper: createWrapper() });

    const payload = {
      medicalConditions: 'Asthma',
      allergies: 'Peanuts',
      medications: null,
      dietaryNeeds: null,
      additionalNotes: null,
      photoMediaConsent: true,
      medicalTreatmentConsent: false,
      dataProcessingConsent: null,
    };

    await act(async () => {
      result.current.mutate(payload);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.upsertHealthRecord).toHaveBeenCalledWith('member-1', payload);
  });

  it('invalidates the health-record and member detail query keys on success', async () => {
    vi.mocked(api.members.upsertHealthRecord).mockResolvedValue({ data: mockHealthRecord } as never);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { result } = renderHook(() => useUpsertMemberHealthRecord('member-1'), { wrapper });

    await act(async () => {
      result.current.mutate({ medicalConditions: 'x' });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['members', 'member-1', 'health-record'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['members', 'member-1'] });
  });

  it('surfaces error on rejection', async () => {
    vi.mocked(api.members.upsertHealthRecord).mockRejectedValue(new Error('Forbidden'));

    const { result } = renderHook(() => useUpsertMemberHealthRecord('member-1'), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate({ medicalConditions: 'x' });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Forbidden');
  });
});

// ── useUnguardedMinors ─────────────────────────────────────

const mockUnguardedMinor = {
  id: 'minor-1',
  firstName: 'Sam',
  lastName: 'Young',
  dateOfBirth: '2015-04-10',
  branchName: 'Central',
  guardianStatus: 'none',
  guardianName: null,
};

/** The endpoint pages now, so the hook returns the envelope, not a bare array. */
const unguardedPage = {
  data: [mockUnguardedMinor],
  meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
};

describe('useUnguardedMinors', () => {
  it('uses query key ["members", "unguarded-minors", null] and returns res.data', async () => {
    vi.mocked(api.members.listUnguardedMinors).mockResolvedValue({ data: unguardedPage } as never);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { result } = renderHook(() => useUnguardedMinors(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // No branch and no page: both are optional, and the server defaults the
    // page. The call is made with an empty object rather than `undefined`
    // now that the branch and the page are spread in separately.
    expect(api.members.listUnguardedMinors).toHaveBeenCalledWith({});
    expect(result.current.data).toEqual(unguardedPage);
    expect(qc.getQueryData(['members', 'unguarded-minors', null, null])).toEqual(unguardedPage);
  });

  it('passes the page through and keys on it, so page 2 is not served page 1', async () => {
    vi.mocked(api.members.listUnguardedMinors).mockResolvedValue({ data: unguardedPage } as never);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { result } = renderHook(() => useUnguardedMinors(undefined, { page: 2, limit: 50 }), {
      wrapper,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.listUnguardedMinors).toHaveBeenCalledWith({ page: 2, limit: 50 });
    // The page is part of the key. Without it page 2 would be served the
    // cached page 1 and the Next button would change nothing.
    expect(qc.getQueryData(['members', 'unguarded-minors', null, { page: 2, limit: 50 }])).toEqual(
      unguardedPage,
    );
  });

  it('keys by branchId and passes it through to the api', async () => {
    const empty = { data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } };
    vi.mocked(api.members.listUnguardedMinors).mockResolvedValue({ data: empty } as never);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { result } = renderHook(() => useUnguardedMinors('branch-9'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.listUnguardedMinors).toHaveBeenCalledWith({ branchId: 'branch-9' });
    expect(qc.getQueryData(['members', 'unguarded-minors', 'branch-9', null])).toEqual(empty);
  });

  it('exposes the error (e.g. 403) instead of swallowing it', async () => {
    vi.mocked(api.members.listUnguardedMinors).mockRejectedValue(new Error('Forbidden'));

    const { result } = renderHook(() => useUnguardedMinors(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('Forbidden');
  });
});

// ── Guardian links ─────────────────────────────────────────

describe('guardian hooks', () => {
  const link = {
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

  it('reads the guardians for a member', async () => {
    vi.mocked(api.members.guardians.list).mockResolvedValue({ data: [link] } as never);

    const { result } = renderHook(() => useMemberGuardians('child-1'), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.guardians.list).toHaveBeenCalledWith('child-1');
    expect(result.current.data).toEqual([link]);
  });

  /**
   * This is a safeguarding read, so calling it for an adult member or for a
   * reader with no standing is a 403 the screen has no use for. Every caller
   * already knows whether the member in front of it is a protected minor.
   */
  it('does not fetch while the caller says not to', () => {
    renderHook(() => useMemberGuardians('child-1', false), { wrapper: createWrapper() });
    expect(api.members.guardians.list).not.toHaveBeenCalled();
  });

  /**
   * The assertion the UI actually depends on, and the one that was missing.
   *
   * The unguarded-minors queue is computed from exactly this link. Without the
   * queue in the invalidation set, a Safeguarding Lead attaches a guardian,
   * the red row stays exactly where it was, so they attach again and get a
   * conflict error about a link they just made. `['members']` alone does not
   * reach it: the queue's key carries its page.
   */
  it('attaching clears the child off the unguarded queue', async () => {
    vi.mocked(api.members.guardians.attach).mockResolvedValue({ data: link } as never);

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useAttachGuardian(), { wrapper });
    await act(async () => {
      result.current.mutate({ memberId: 'child-1', data: { guardianMemberId: 'adult-9' } });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.members.guardians.attach).toHaveBeenCalledWith('child-1', {
      guardianMemberId: 'adult-9',
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['members', 'unguarded-minors'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['members', 'child-1', 'guardians'] });
  });

  /**
   * And the other way: removing the last guardian puts the child BACK on the
   * queue, which is the whole point of a queue nobody has to remember to look
   * at. A stale list would hide a child who has just lost their only guardian.
   */
  it('removing puts the child back on the unguarded queue', async () => {
    vi.mocked(api.members.guardians.detach).mockResolvedValue({ data: { id: 'link-1' } } as never);

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useDetachGuardian(), { wrapper });
    await act(async () => {
      result.current.mutate({ memberId: 'child-1', guardianMemberId: 'adult-9' });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // The guardian's member id, not the link id. The route is keyed on that,
    // and a 404 from the wrong one reads to the user as "already removed".
    expect(api.members.guardians.detach).toHaveBeenCalledWith('child-1', 'adult-9');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['members', 'unguarded-minors'] });
  });
});
