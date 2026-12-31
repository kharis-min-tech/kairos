import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

// ── next/navigation ────────────────────────────────────────
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'member-1' }),
  useRouter: () => ({ push: vi.fn() }),
}));

// ── auth store: admin so canManage = true ──────────────────
let auth: { user: { id: string; systemRole: string }; activeRole: string } = {
  user: { id: 'admin-1', systemRole: 'admin' },
  activeRole: 'admin',
};
vi.mock('@/lib/auth-store', () => ({
  useAuthStore: (selector?: (s: typeof auth) => unknown) => (selector ? selector(auth) : auth),
}));

// ── hooks ──────────────────────────────────────────────────
const resetMfaMutate = vi.fn();
const detachMutate = vi.fn();
/** Guardians on the record under test. Empty unless a test puts somebody there. */
let guardianData: Array<Record<string, unknown>> = [];
const assignRoleMutate = vi.fn();
let memberData: Record<string, unknown>;
let healthData: unknown;
// The roles mocks were fixed empty lists, which is why the church-scope bug
// survived: the role card rendered nothing in every test.
let memberRolesData: Array<Record<string, unknown>> = [];
let allRolesData: Array<Record<string, unknown>> = [];

vi.mock('@/hooks/use-members', () => ({
  useMember: () => ({ data: memberData, isLoading: false, error: null }),
  useMemberRoles: () => ({ data: memberRolesData }),
  useRemoveRole: () => ({ mutate: vi.fn() }),
  useDeactivateMember: () => ({ mutate: vi.fn() }),
  useReactivateMember: () => ({ mutate: vi.fn() }),
  useResetMemberMfa: () => ({ mutate: resetMfaMutate }),
  useApproveMember: () => ({ mutate: vi.fn() }),
  useAssignRole: () => ({ mutate: assignRoleMutate, error: null, isPending: false }),
  useAllRoles: () => ({ data: allRolesData }),
  useSetMembershipClass: () => ({ mutate: vi.fn(), isPending: false }),
  useMemberHealthRecord: () => ({ data: healthData, isLoading: false, error: null }),
  useUpsertMemberHealthRecord: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useMemberFollowupHistory: () => ({ data: [], isLoading: false, error: null }),
  // The guardians panel, which renders beside the health section for a minor.
  // Overridable so a test can put somebody on the record.
  useMemberGuardians: () => ({ data: guardianData, isLoading: false, isError: false, error: null }),
  useAttachGuardian: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, reset: vi.fn() }),
  useDetachGuardian: () => ({ mutate: detachMutate, isPending: false }),
  useMembers: () => ({ data: { data: [] }, isLoading: false, isError: false, error: null }),
}));

// The groups the member is in, which is what the follow-up context picker
// offers. Empty by default: most members are in neither.
let memberFellowships: Array<{ id: string; fellowshipName: string }> = [];
let memberDepartments: Array<{ id: string; departmentName: string }> = [];
const createFellowshipFollowupMutate = vi.fn();
const createDepartmentFollowupMutate = vi.fn();
const createBranchFollowupMutate = vi.fn();

vi.mock('@/hooks/use-fellowships', () => ({
  useFellowships: () => ({ data: { data: memberFellowships }, isLoading: false }),
  useAddFellowshipMember: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, error: null }),
  useCreateFellowshipFollowup: () => ({
    mutate: createFellowshipFollowupMutate,
    isPending: false,
  }),
}));

vi.mock('@/hooks/use-departments', () => ({
  useDepartments: () => ({ data: { data: memberDepartments }, isLoading: false }),
  useCreateDepartmentFollowup: () => ({
    mutate: createDepartmentFollowupMutate,
    isPending: false,
  }),
}));

vi.mock('@/hooks/use-followups', () => ({
  useCreateBranchFollowup: () => ({ mutate: createBranchFollowupMutate, isPending: false }),
}));

vi.mock('@/hooks/use-branches', () => ({
  useBranches: () => ({ data: [] }),
  // PR 131 pointed the picker at the branches the server will accept a write
  // for. The role tests need one in it.
  useWritableBranches: () => ({ data: [{ id: 'branch-1', branchName: 'London Central' }] }),
}));

// Guardianship: a parent holds no grant at all, so the safeguarding section's
// render gate has to consult this as well as the capability.
let myChildren: Array<{ id: string }> = [];
vi.mock('@/hooks/use-me', () => ({
  useMyChildren: () => ({ data: myChildren }),
}));

// Capabilities. `null` (the default) mirrors the real hook for the two cases
// these tests use: a platform admin holds everything, a plain member holds
// nothing. Assign a list to give a grant-holding caller exactly those.
let grantedCaps: string[] | null = null;
vi.mock('@/hooks/use-capabilities', () => ({
  useCapabilities: () => ({
    has: (cap: string) =>
      grantedCaps === null ? auth.user.systemRole === 'admin' : grantedCaps.includes(cap),
    grants: [],
    grantsOf: () => [],
    systemRole: auth.user.systemRole,
  }),
}));

import MemberDetailPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const baseMember = {
  id: 'member-1',
  firstName: 'Tim',
  lastName: 'Minor',
  email: 'tim@example.com',
  phone: '0700',
  gender: 'Male',
  dateOfBirth: '2015-01-01',
  membershipDate: '2024-01-01',
  address: '1 Road',
  city: 'Town',
  postalCode: 'AB1',
  emergencyContactName: 'Mum',
  emergencyContactRelationship: 'Mother',
  emergencyContactPhone: '0711',
  homeBranchId: 'branch-1',
  isActive: true,
  approvalStatus: 'approved',
  systemRole: 'member',
};

const fullRecord = {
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
};

beforeEach(() => {
  vi.clearAllMocks();
  healthData = undefined;
  myChildren = [];
  grantedCaps = null;
  memberRolesData = [];
  allRolesData = [];
  memberFellowships = [];
  memberDepartments = [];
  auth = { user: { id: 'admin-1', systemRole: 'admin' }, activeRole: 'admin' };
});

describe('MemberDetailPage — minor protection', () => {
  it('shows the minor badge when isMinor', () => {
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    render(<MemberDetailPage />, { wrapper });
    expect(screen.getByText(/minor, protected/i)).toBeInTheDocument();
  });

  /**
   * Both dates arrive from the API as bare `YYYY-MM-DD` and were rendered
   * straight into the row, so a child's date of birth read "2015-01-01".
   *
   * The P2-A dates survey did not find these: it grepped for
   * `toLocaleDateString` calls passed the wrong locale, and a raw ISO string
   * printed with no formatter at all is a different defect that the same grep
   * cannot see.
   */
  it('renders dates of birth and membership in UK order, not as ISO strings', () => {
    memberData = {
      ...baseMember,
      dateOfBirth: '2015-01-01',
      membershipDate: '2024-03-09',
      isMinor: false,
      redacted: false,
    };
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText('01/01/2015')).toBeInTheDocument();
    expect(screen.getByText('09/03/2024')).toBeInTheDocument();
    // 09/03 and 03/09 are both valid dates, so the ISO form has to be absent
    // as well as the UK form present, or the assertion proves nothing about
    // the ORDER.
    expect(screen.queryByText('2015-01-01')).not.toBeInTheDocument();
    expect(screen.queryByText('2024-03-09')).not.toBeInTheDocument();
  });

  it('still shows an em dash where a member has no date on file', () => {
    // `formatShortDate` falls back to the same em dash InfoRow used before, so
    // wrapping the value changed nothing for an empty one.
    memberData = {
      ...baseMember,
      dateOfBirth: null,
      membershipDate: null,
      isMinor: false,
      redacted: false,
    };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByText('Invalid Date')).not.toBeInTheDocument();
    expect(screen.queryByText('NaN/NaN/NaN')).not.toBeInTheDocument();
  });

  it('does not show a minor badge or health section for a non-minor', () => {
    memberData = { ...baseMember, dateOfBirth: '1990-01-01', isMinor: false, redacted: false };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByText(/minor, protected/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/safeguarding & health/i)).not.toBeInTheDocument();
    // normal field values are shown
    expect(screen.getByText('tim@example.com')).toBeInTheDocument();
  });

  it('redacted view shows locked notices and no health values', () => {
    memberData = {
      ...baseMember,
      email: null,
      phone: null,
      dateOfBirth: null,
      address: null,
      city: null,
      postalCode: null,
      emergencyContactName: null,
      emergencyContactRelationship: null,
      emergencyContactPhone: null,
      isMinor: true,
      redacted: true,
    };
    render(<MemberDetailPage />, { wrapper });

    // Each of the 9 redacted fields (email, phone, DOB, address, city, postal
    // code, emergency name/relationship/phone) renders the locked notice with a
    // real em-dash — a literal "—" would not match this regex.
    expect(screen.getAllByText(/hidden, safeguarding protected/i).length).toBeGreaterThanOrEqual(9);
    expect(screen.getByText(/need safeguarding access/i)).toBeInTheDocument();
    // health values are NOT rendered
    expect(screen.queryByText('Asthma')).not.toBeInTheDocument();
    expect(screen.queryByText('Peanuts')).not.toBeInTheDocument();
    // gender (non-protected) still shows
    expect(screen.getByText('Male')).toBeInTheDocument();
  });

  it('full-access view renders the health section with values and consent states', () => {
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText(/safeguarding & health/i)).toBeInTheDocument();
    expect(screen.getByText('Asthma')).toBeInTheDocument();
    expect(screen.getByText('Peanuts')).toBeInTheDocument();
    // consent states
    expect(screen.getByText(/photo & media/i).closest('div')).toHaveTextContent(/granted/i);
    expect(screen.getByText(/medical treatment/i).closest('div')).toHaveTextContent(/declined/i);
    expect(screen.getByText(/data processing/i).closest('div')).toHaveTextContent(/not recorded/i);
  });

  // The API now gates health records on `safeguarding:read` scoped to the
  // subject's branch, while the directory record stays on `branch:read`. So a
  // branch admin sees an UNREDACTED member record (redacted: false) and would
  // have rendered this section, fetched, and been 403'd.
  it('hides the health section from a branch admin with no safeguarding grant', () => {
    auth = { user: { id: 'badmin-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = ['branch:read', 'branch:write'];
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    render(<MemberDetailPage />, { wrapper });

    // The directory record is still fully visible to them — that is deliberate,
    // because they may edit it and redaction nulls rather than hides.
    expect(screen.getByText('tim@example.com')).toBeInTheDocument();
    // The clinical record is not.
    expect(screen.queryByText(/safeguarding & health/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Asthma')).not.toBeInTheDocument();
  });

  it('shows the health section to a guardian who holds no grant at all', () => {
    auth = { user: { id: 'parent-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = [];
    myChildren = [{ id: 'member-1' }];
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText(/safeguarding & health/i)).toBeInTheDocument();
    expect(screen.getByText('Asthma')).toBeInTheDocument();
  });

  // ── Guardians ────────────────────────────────────────────
  //
  // Beside the health section, behind the same read gate, because the two
  // answer the same question from different sides: who may see this child's
  // record. The attach endpoint refuses an adult subject outright, so there is
  // nothing to render for one.

  const emma = {
    id: 'link-1',
    memberId: 'member-1',
    guardianMemberId: 'adult-9',
    guardianFirstName: 'Emma',
    guardianLastName: 'Thompson',
    guardianPhotoUrl: null,
    guardianBranchName: 'London Central',
    guardianIsActive: true,
    relationship: 'Mother',
    isPrimary: true,
  };

  it('lists the guardians on a minor record, with the relationship', () => {
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    guardianData = [emma];
    render(<MemberDetailPage />, { wrapper });

    // Scoped to the guardian row. The member's own emergency-contact
    // relationship on this fixture is also "Mother", which is exactly the
    // confusion this panel exists to resolve: one of them is an account with
    // sight of the record and the other is a note about who to ring.
    const row = screen.getByText(/Emma Thompson/).closest('li');
    expect(row).toHaveTextContent('Emma Thompson');
    expect(row).toHaveTextContent('Mother');
    expect(row).toHaveTextContent('London Central');
  });

  it('renders no guardians panel for an adult member', () => {
    memberData = { ...baseMember, dateOfBirth: '1990-01-01', isMinor: false, redacted: false };
    guardianData = [emma];
    render(<MemberDetailPage />, { wrapper });

    expect(screen.queryByRole('button', { name: 'Attach guardian' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Emma Thompson/)).not.toBeInTheDocument();
  });

  /**
   * The empty state names the other way to make a child reachable, because the
   * commonest reason nobody is listed is a parent who worships elsewhere and
   * can never hold an account here.
   */
  it('points at the emergency contact when nobody is recorded', () => {
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    guardianData = [];
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText(/emergency contact above/i)).toBeInTheDocument();
  });

  /**
   * The asymmetry the API enforces, rendered. A guardian may READ who else
   * holds their child, and may not change it: self-asserted guardianship over
   * somebody else's record is the thing this has to refuse. The parent holds no
   * grant at all, so write is false for them.
   */
  it('lets a guardian see the other guardian but not change it', () => {
    auth = { user: { id: 'parent-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = [];
    myChildren = [{ id: 'member-1' }];
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    guardianData = [emma];
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText(/Emma Thompson/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attach guardian' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove Emma/ })).not.toBeInTheDocument();
  });

  it('offers both actions to a holder of safeguarding write', () => {
    auth = { user: { id: 'sg-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = ['safeguarding:read', 'safeguarding:write'];
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    guardianData = [emma];
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByRole('button', { name: 'Attach guardian' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove Emma Thompson/ })).toBeInTheDocument();
  });

  /**
   * A live link whose adult has been deactivated. This is what the queue
   * reports as "Guardian inactive": grant resolution needs both sides active,
   * so the link reaches nobody and the row has to say so rather than looking
   * like the child is covered.
   */
  it('says so when a listed guardian has been deactivated', () => {
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    guardianData = [{ ...emma, guardianIsActive: false }];
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText(/this link reaches nobody/i)).toBeInTheDocument();
  });

  /**
   * Removal REVOKES access rather than tidying a list, so the confirmation
   * names the consequence instead of asking "are you sure?".
   */
  it('names what removal revokes before removing', async () => {
    auth = { user: { id: 'sg-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = ['safeguarding:read', 'safeguarding:write'];
    memberData = { ...baseMember, isMinor: true, redacted: false };
    healthData = fullRecord;
    guardianData = [emma];
    render(<MemberDetailPage />, { wrapper });

    await userEvent.click(screen.getByRole('button', { name: /Remove Emma Thompson/ }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/lose access/i);
    expect(dialog).toHaveTextContent(/health details/i);

    await userEvent.click(screen.getByRole('button', { name: 'Remove guardian' }));
    expect(detachMutate).toHaveBeenCalledWith(
      { memberId: 'member-1', guardianMemberId: 'adult-9' },
      expect.anything(),
    );
  });
});

describe('MemberDetailPage — self-edit + fellowship request flow', () => {
  it('shows "Edit my profile" CTA when viewing own profile', () => {
    auth = { user: { id: 'member-1', systemRole: 'member' }, activeRole: 'member' };
    memberData = { ...baseMember, dateOfBirth: '1990-01-01' };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.getByText(/Edit my profile/i)).toBeInTheDocument();
  });

  it('does NOT show "Edit my profile" CTA when viewing someone else', () => {
    auth = { user: { id: 'admin-1', systemRole: 'admin' }, activeRole: 'admin' };
    memberData = { ...baseMember, dateOfBirth: '1990-01-01' };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByText(/Edit my profile/i)).not.toBeInTheDocument();
  });

  it('member viewing own profile with no fellowship sees the join-request CTA', () => {
    auth = { user: { id: 'member-1', systemRole: 'member' }, activeRole: 'member' };
    memberData = { ...baseMember, dateOfBirth: '1990-01-01' };
    render(<MemberDetailPage />, { wrapper });
    // Unique CardDescription for the no-fellowship self case
    expect(screen.getByText(/You haven't joined a fellowship yet/i)).toBeInTheDocument();
    expect(screen.getByText(/send a join request/i)).toBeInTheDocument();
    // CardDescription for the manager assign case must NOT be present
    expect(screen.queryByText(/Assign this member to a fellowship/i)).toBeNull();
  });

  it('admin viewing a member with no fellowship sees the Assign control', () => {
    auth = { user: { id: 'admin-1', systemRole: 'admin' }, activeRole: 'admin' };
    memberData = { ...baseMember, dateOfBirth: '1990-01-01' };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.getByText(/Assign this member to a fellowship/i)).toBeInTheDocument();
    expect(screen.queryByText(/send a join request/i)).toBeNull();
  });
});

// -- Two-step reset (admin recovery path) -------------------

/**
 * The recovery path for a member who lost the phone holding their
 * authenticator AND never saved their backup codes. Without it they are
 * locked out permanently, which is why it is admin-only.
 */
describe('MemberDetailPage - resetting two-step sign-in', () => {
  beforeEach(() => {
    resetMfaMutate.mockReset();
    memberData = { ...baseMember, dateOfBirth: '1990-01-01', isMinor: false, redacted: false };
    auth = { user: { id: 'admin-1', systemRole: 'admin' }, activeRole: 'admin' };
  });

  it('offers the reset to an admin', () => {
    render(<MemberDetailPage />, { wrapper });
    expect(screen.getByRole('button', { name: /reset two-step/i })).toBeInTheDocument();
  });

  it('does not offer it to a member without the admin role', () => {
    auth = { user: { id: 'other-1', systemRole: 'member' }, activeRole: 'member' };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByRole('button', { name: /reset two-step/i })).not.toBeInTheDocument();
  });

  it('does not offer it for a deactivated member', () => {
    memberData = { ...memberData, isActive: false };
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByRole('button', { name: /reset two-step/i })).not.toBeInTheDocument();
  });

  /**
   * The confirmation is the control here: the server cannot tell whether the
   * admin has verified who they are speaking to, so the dialog has to say
   * what the reset costs before it happens.
   */
  it('asks before it resets anything', async () => {
    render(<MemberDetailPage />, { wrapper });
    await userEvent.click(screen.getByRole('button', { name: /reset two-step/i }));
    expect(resetMfaMutate).not.toHaveBeenCalled();
  });
});

// -- Church-scoped roles -----------------------------------

/**
 * Three roles reach the whole church rather than one branch: Safeguarding
 * Head, Membership Admin and Gift Aid Admin.
 *
 * This page rendered `branchName` as the scope of every role, and required a
 * branch before it would let you assign one. So granting Gift Aid Admin meant
 * answering a mandatory question the grant then ignored, and the role then
 * read "London Central" on a page describing authority over every branch. The
 * revoke confirmation said it too, which is the sharper half: an admin could
 * agree to remove a role "at London Central" and remove it everywhere.
 */
describe('MemberDetailPage - a church-wide role is not a branch role', () => {
  const churchRole = {
    id: 'ra-1',
    roleId: 'role-gift-aid',
    roleName: 'Gift Aid Admin',
    branchId: 'branch-1',
    branchName: 'London Central',
    scopeKind: 'church',
    scopeId: '00000000-0000-0000-0000-000000000000',
    assignedDate: '2026-01-01',
    endDate: null,
    isActive: true,
    notes: null,
  };

  beforeEach(() => {
    memberData = { ...baseMember, dateOfBirth: '1990-01-01', isMinor: false, redacted: false };
  });

  /** The roles card's Assign, not the fellowship card's, which shares the name. */
  function assignRoleButton(): HTMLElement {
    const block = screen.getByText('Assign Role').closest('div')!;
    return within(block).getByRole('button', { name: 'Assign' });
  }

  it('reads Church-wide on an assigned church role, never the filing branch', () => {
    memberRolesData = [churchRole];
    render(<MemberDetailPage />, { wrapper });

    expect(screen.getByText(/Church-wide/)).toBeInTheDocument();
    // "London Central" is where the row is FILED, which is a query handle and
    // not the reach. The branch picker below renders the same name, so this
    // scopes the assertion to the role row itself.
    const roleRow = screen.getByText('Gift Aid Admin').closest('div')!;
    expect(roleRow).not.toHaveTextContent('London Central');
  });

  it('still names the branch on a branch role', () => {
    memberRolesData = [
      { ...churchRole, roleName: 'Branch Data Admin', scopeKind: 'branch', scopeId: 'branch-1' },
    ];
    render(<MemberDetailPage />, { wrapper });

    const roleRow = screen.getByText('Branch Data Admin').closest('div')!;
    expect(roleRow).toHaveTextContent('London Central');
  });

  it('hides the branch picker once a church role is chosen, and enables Assign', async () => {
    allRolesData = [
      { id: 'role-gift-aid', roleName: 'Gift Aid Admin', description: null, scopeKind: 'church' },
    ];
    render(<MemberDetailPage />, { wrapper });

    // Before: the branch question is being asked and Assign is blocked on it.
    expect(screen.getByText('Select branch…')).toBeInTheDocument();
    expect(assignRoleButton()).toBeDisabled();

    await userEvent.click(screen.getByText('Select role…'));
    await userEvent.click(screen.getByRole('button', { name: 'Gift Aid Admin' }));

    // After: there is no branch to pick, so it is not asked for and Assign
    // works. This is the whole point, the grant covers every branch.
    expect(screen.queryByText('Select branch…')).not.toBeInTheDocument();
    expect(screen.getByText('Church-wide')).toBeInTheDocument();
    expect(assignRoleButton()).toBeEnabled();
  });

  it('keeps asking for a branch when the chosen role is branch-scoped', async () => {
    allRolesData = [
      { id: 'role-bda', roleName: 'Branch Data Admin', description: null, scopeKind: 'branch' },
    ];
    render(<MemberDetailPage />, { wrapper });

    await userEvent.click(screen.getByText('Select role…'));
    await userEvent.click(screen.getByRole('button', { name: 'Branch Data Admin' }));

    expect(screen.getByText('Select branch…')).toBeInTheDocument();
    expect(assignRoleButton()).toBeDisabled();
  });

  it('sends no branchId at all for a church role', async () => {
    // Not the branch left over in picker state. The server files a church row
    // under the member's home branch; sending a stale pick would put the
    // filing handle somewhere arbitrary.
    allRolesData = [
      { id: 'role-gift-aid', roleName: 'Gift Aid Admin', description: null, scopeKind: 'church' },
    ];
    render(<MemberDetailPage />, { wrapper });

    await userEvent.click(screen.getByText('Select role…'));
    await userEvent.click(screen.getByRole('button', { name: 'Gift Aid Admin' }));
    await userEvent.click(assignRoleButton());

    const [payload] = assignRoleMutate.mock.calls[0]!;
    expect(payload.data).toEqual({ roleId: 'role-gift-aid' });
    expect(payload.data).not.toHaveProperty('branchId');
  });

  it('says the role is being removed church-wide in the confirmation', async () => {
    memberRolesData = [churchRole];
    render(<MemberDetailPage />, { wrapper });

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(screen.getByText(/across the whole church, not just one branch/i)).toBeInTheDocument();
  });
});

// -- Who sees the role controls ----------------------------

/**
 * Role assignment widened from platform-admin-only to "a Branch System Admin
 * may assign in the branch they administer", which is what `branch:rbac` has
 * always meant. This page showed the controls to nobody but a platform admin,
 * so making someone an usher at London Central had to go through head office.
 *
 * The three church-wide roles stay with head office, so a branch admin is not
 * offered them at all rather than offered them and refused.
 */
describe('MemberDetailPage - who may hand out a role', () => {
  beforeEach(() => {
    memberData = { ...baseMember, dateOfBirth: '1990-01-01', isMinor: false, redacted: false };
    allRolesData = [
      { id: 'role-bda', roleName: 'Branch Data Admin', description: null, scopeKind: 'branch' },
      { id: 'role-gift-aid', roleName: 'Gift Aid Admin', description: null, scopeKind: 'church' },
    ];
  });

  /** A Branch System Admin over this member's branch. */
  function asBranchAdmin() {
    auth = { user: { id: 'badmin-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = ['branch:read', 'branch:write', 'branch:rbac', 'signup:approve'];
  }

  it('offers the controls to a branch administrator', () => {
    asBranchAdmin();
    render(<MemberDetailPage />, { wrapper });
    expect(screen.getByText('Assign Role')).toBeInTheDocument();
  });

  it('does not offer them to a Branch Data Admin, who holds no branch:rbac', () => {
    // An ops role that could appoint its own successors would be a
    // privilege-escalation path out of an ops role, which is why
    // BranchDataAdmin deliberately does not carry branch:rbac.
    auth = { user: { id: 'dadmin-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = ['branch:read', 'branch:write', 'signup:approve'];
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByText('Assign Role')).not.toBeInTheDocument();
  });

  it('does not offer them to a plain member', () => {
    auth = { user: { id: 'other-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = [];
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByText('Assign Role')).not.toBeInTheDocument();
  });

  it('hides the church-wide roles from a branch administrator', async () => {
    asBranchAdmin();
    render(<MemberDetailPage />, { wrapper });

    await userEvent.click(screen.getByText('Select role…'));

    expect(screen.getByRole('button', { name: 'Branch Data Admin' })).toBeInTheDocument();
    // Offered and then refused by the server is the shape PR 5 was about.
    expect(screen.queryByRole('button', { name: 'Gift Aid Admin' })).not.toBeInTheDocument();
  });

  it('still offers them to a platform admin', async () => {
    render(<MemberDetailPage />, { wrapper });
    await userEvent.click(screen.getByText('Select role…'));
    expect(screen.getByRole('button', { name: 'Gift Aid Admin' })).toBeInTheDocument();
  });

  it('offers a branch administrator only the branches they administer', async () => {
    // `useWritableBranches` answers branch:write, which a Branch Data Admin
    // holds without branch:rbac, so the list has to be narrowed again here or
    // the picker offers branches the server will refuse.
    auth = { user: { id: 'badmin-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = ['branch:read', 'branch:write', 'signup:approve', 'branch:rbac'];
    render(<MemberDetailPage />, { wrapper });

    await userEvent.click(screen.getByText('Select role…'));
    await userEvent.click(screen.getByRole('button', { name: 'Branch Data Admin' }));

    // The capability mock answers for every branch, so this asserts the
    // filter is wired rather than which branches came back.
    await userEvent.click(screen.getByText('Select branch…'));
    expect(screen.getByRole('button', { name: 'London Central' })).toBeInTheDocument();
  });
});

// ── Logging a follow-up ────────────────────────────────────
//
// `POST /api/followups` existed, was validated, and had no caller in either
// app, so the three follow-up queues named people needing contact and nothing
// could record that the contact had happened. The control goes on the
// member's page rather than only inside a queue (09/12/2026), so you can log
// on anybody.

describe('MemberDetailPage — logging a follow-up', () => {
  beforeEach(() => {
    memberData = { ...baseMember, dateOfBirth: '1990-01-01', isMinor: false, redacted: false };
  });

  it('offers the control to a caller who may write to the member\'s branch', () => {
    render(<MemberDetailPage />, { wrapper });
    expect(screen.getByTestId('log-followup-open')).toBeInTheDocument();
  });

  it('offers a member no way to log a follow-up on themselves', async () => {
    // They can READ their own history, and `createBranchFollowup` wants
    // branch:write on the subject's branch, so a control here would only ever
    // produce a 403.
    auth = { user: { id: 'member-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = [];
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByTestId('log-followup-open')).not.toBeInTheDocument();
  });

  it('offers no control to a caller with no write over the branch', () => {
    auth = { user: { id: 'other-1', systemRole: 'member' }, activeRole: 'member' };
    grantedCaps = [];
    render(<MemberDetailPage />, { wrapper });
    expect(screen.queryByTestId('log-followup-open')).not.toBeInTheDocument();
  });

  it('asks which context the contact was in, pastoral first', async () => {
    // The logger declares it every time, rather than it being inferred from
    // the groups the member happens to be in: a pastor ringing somebody who
    // is also in a K-Group has made pastoral contact, and the two records are
    // visible to different people.
    memberFellowships = [{ id: 'f-1', fellowshipName: 'Mandeville K-Group' }];
    memberDepartments = [{ id: 'd-1', departmentName: 'Ushers' }];
    const user = userEvent.setup();
    render(<MemberDetailPage />, { wrapper });
    await user.click(screen.getByTestId('log-followup-open'));

    const picker = screen.getByLabelText(/log this as/i);
    expect(picker).toBeInTheDocument();
    expect(screen.getByText(/pastoral \(no group\)/i)).toBeInTheDocument();
  });

  it('records a pastoral follow-up against the member on the page', async () => {
    const user = userEvent.setup();
    render(<MemberDetailPage />, { wrapper });
    await user.click(screen.getByTestId('log-followup-open'));

    await user.click(screen.getByRole('button', { name: /phone call/i }));
    const reached = screen.getByText(/reached them\?/i).closest('div')!;
    await user.click(within(reached).getByRole('button', { name: /^yes$/i }));
    await user.click(screen.getByRole('button', { name: /save follow-up/i }));

    expect(createBranchFollowupMutate).toHaveBeenCalledTimes(1);
    expect(createBranchFollowupMutate.mock.calls[0]![0]).toMatchObject({
      memberId: 'member-1',
      type: 'contact',
      methods: ['phone_call'],
      contactReached: true,
    });
    // Pastoral is the branch route, never a group one.
    expect(createFellowshipFollowupMutate).not.toHaveBeenCalled();
    expect(createDepartmentFollowupMutate).not.toHaveBeenCalled();
  });

  it('sends a fellowship-context follow-up to the fellowship, not the branch', async () => {
    // The context is not decoration: it decides which record is written and
    // therefore who can read it.
    memberFellowships = [{ id: 'f-1', fellowshipName: 'Mandeville K-Group' }];
    const user = userEvent.setup();
    render(<MemberDetailPage />, { wrapper });
    await user.click(screen.getByTestId('log-followup-open'));

    // CustomSelect is a button plus a popover, not a native select, so this
    // has to be driven the way a person drives it.
    await user.click(screen.getByLabelText(/log this as/i));
    await user.click(screen.getByText('Fellowship: Mandeville K-Group'));
    await user.click(screen.getByRole('button', { name: /phone call/i }));
    const reached = screen.getByText(/reached them\?/i).closest('div')!;
    await user.click(within(reached).getByRole('button', { name: /^yes$/i }));
    await user.click(screen.getByRole('button', { name: /save follow-up/i }));

    expect(createFellowshipFollowupMutate).toHaveBeenCalledTimes(1);
    expect(createFellowshipFollowupMutate.mock.calls[0]![0]).toMatchObject({
      fellowshipId: 'f-1',
      memberId: 'member-1',
    });
    expect(createBranchFollowupMutate).not.toHaveBeenCalled();
  });
});
