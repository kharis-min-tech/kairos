import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import MembershipPage from './page';

// ── Mocks ─────────────────────────────────────────────────

// The admin gate is `membership:admin` at CHURCH scope, NOT
// `systemRole === 'admin'`. Driving the mock through `has` rather than the
// role is the point: a Membership Admin holds no platform authority.
let hasMembershipAdmin = false;
vi.mock('@/hooks/use-capabilities', () => ({
  useCapabilities: () => ({
    systemRole: 'member' as const,
    has: (cap: string) => cap === 'membership:admin' && hasMembershipAdmin,
  }),
}));

let cohorts: unknown[] = [];
let mine: unknown = {
  enrollment: null,
  readiness: null,
  interest: null,
  confirmed: false,
  confirmedAt: null,
};
const expressMutate = vi.fn();
const withdrawMutate = vi.fn();

vi.mock('@/hooks/use-membership', () => ({
  useMembershipCohorts: () => ({ data: { cohorts }, isLoading: false }),
  useMyMembership: () => ({ data: mine }),
  useExpressInterest: () => ({ mutate: expressMutate, isPending: false }),
  useWithdrawInterest: () => ({ mutate: withdrawMutate, isPending: false }),
  // Champion branch-view hook — tests here are focused on the member-facing
  // and admin flows, not the Champion panel; return undefined and let the
  // page's conditional render skip it.
  useMembershipBranchView: () => ({ data: undefined, isLoading: false }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const cohort = {
  id: 'c1',
  name: 'Autumn 2026',
  startDate: '2026-09-01',
  graduationDate: '2026-10-01',
  finalTestDeadline: null,
  status: 'active' as const,
  enrolmentOpen: true,
  homeworkPassMark: 50,
  quizPassMark: 50,
  finalTestPassMark: 50,
  isActive: true,
  createdAt: '',
  updatedAt: '',
  enrolledCount: 12,
  graduatedCount: 3,
  sessionCount: 4,
};

beforeEach(() => {
  vi.clearAllMocks();
  hasMembershipAdmin = false;
  cohorts = [cohort];
  mine = { enrollment: null, endedEnrollment: null, readiness: null, interest: null, confirmed: false, confirmedAt: null };
});

describe('MembershipPage', () => {
  it('lists cohorts with their enrolment counts for a membership admin', () => {
    hasMembershipAdmin = true;
    render(<MembershipPage />);
    expect(screen.getByText('Autumn 2026')).toBeInTheDocument();
    expect(screen.getByText(/12 enrolled/)).toBeInTheDocument();
  });

  it('does NOT surface the cohort list to a non-admin (waitlist card only)', () => {
    render(<MembershipPage />);
    // Non-admins see MyMembershipCard and nothing about cohorts by name.
    expect(screen.queryByText('Autumn 2026')).not.toBeInTheDocument();
  });

  it('shows the admin CTAs only to a membership admin', () => {
    render(<MembershipPage />);
    expect(screen.queryByText('New cohort')).not.toBeInTheDocument();
    expect(screen.queryByText('Interest pool')).not.toBeInTheDocument();

    hasMembershipAdmin = true;
    render(<MembershipPage />);
    expect(screen.getByText('New cohort')).toBeInTheDocument();
    expect(screen.getByText('Interest pool')).toBeInTheDocument();
  });

  it('never offers a per-cohort enrol button — enrolment is not self-service', () => {
    render(<MembershipPage />);
    expect(screen.queryByRole('button', { name: /enrol me/i })).not.toBeInTheDocument();
  });

  it('offers the interest list when the member has no enrolment and no entry', () => {
    render(<MembershipPage />);
    expect(screen.getByRole('button', { name: /join the list/i })).toBeInTheDocument();
  });

  it('shows the wait and an opt-out once the member is on the list', () => {
    mine = {
      enrollment: null,
      readiness: null,
      interest: {
        status: 'waiting',
        expressedAt: '2026-03-01',
        expiresAt: '2026-08-28',
      },
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);
    expect(screen.getByText(/on the list for the next class/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /take me off/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /join the list/i })).not.toBeInTheDocument();
  });

  it('says a place LAPSED rather than silently offering the list again', () => {
    // The whole point of the two-stage model: someone who drifted away for a
    // season must be told their place ended, not quietly shown a fresh button
    // as though nothing had happened.
    mine = {
      enrollment: null,
      readiness: null,
      interest: { status: 'lapsed', expressedAt: '2025-09-01', expiresAt: '2026-03-01' },
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);
    expect(screen.getByText(/place on the list has ended/i)).toBeInTheDocument();
    expect(screen.getByText(/lapsed on/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /join again/i })).toBeInTheDocument();
  });

  it('hides the interest list once the member is enrolled in a cohort', () => {
    mine = {
      enrollment: { cohortName: 'Autumn 2026' },
      readiness: { eligible: false, outstanding: ['Final test not passed'] },
      interest: { status: 'admitted' },
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);
    expect(screen.queryByRole('button', { name: /join the list/i })).not.toBeInTheDocument();
  });

  it('surfaces the outstanding graduation requirements on the progress card', () => {
    mine = {
      enrollment: { cohortName: 'Autumn 2026' },
      readiness: {
        eligible: false,
        outstanding: ['Has not attended the induction ceremony'],
      },
      interest: null,
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);
    expect(
      screen.getByText(/Has not attended the induction ceremony/),
    ).toBeInTheDocument();
  });

  it('shows the confirmed-Member state instead of a cohort progress card', () => {
    mine = {
      enrollment: null,
      readiness: null,
      interest: null,
      confirmed: true,
      confirmedAt: '2026-05-01',
    };
    render(<MembershipPage />);
    expect(screen.getByText(/You are a confirmed Member/)).toBeInTheDocument();
    // Already a Member, so nothing to join.
    expect(screen.queryByRole('button', { name: /join the list/i })).not.toBeInTheDocument();
  });

  // ── An enrolment that has ended ─────────────────────────
  //
  // The bug these cover: `me` used to return the member's latest enrolment
  // of ANY status in `enrollment`, and this component reads that field as
  // "the class you are in". A member her admin had removed kept seeing
  // "Your progress in <cohort> — In progress" with the unmet requirements
  // listed underneath. An ended enrolment now arrives as `endedEnrollment`,
  // which is a different field carrying no readiness.

  it('does NOT show a progress card once the member has been removed', () => {
    mine = {
      enrollment: null,
      endedEnrollment: {
        cohortId: 'c1',
        cohortName: 'Autumn 2026',
        status: 'withdrawn',
        withdrawnReason: 'stopped_attending',
        endedAt: '2026-12-07',
      },
      readiness: null,
      interest: null,
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);

    expect(screen.queryByText(/In progress/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your progress in/)).not.toBeInTheDocument();
  });

  it('says the member is no longer in the class rather than going silent', () => {
    mine = {
      enrollment: null,
      endedEnrollment: {
        cohortId: 'c1',
        cohortName: 'Autumn 2026',
        status: 'withdrawn',
        withdrawnReason: 'stopped_attending',
        endedAt: '2026-12-07',
      },
      readiness: null,
      interest: null,
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);

    // Named, so she knows which class and can tell it is not a glitch.
    expect(screen.getByText(/You are no longer in Autumn 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Speak to a membership admin/)).toBeInTheDocument();
  });

  it('tells a deferred member they were moved, and does not ask them to rejoin', () => {
    mine = {
      enrollment: null,
      endedEnrollment: {
        cohortId: 'c1',
        cohortName: 'Autumn 2026',
        status: 'deferred',
        withdrawnReason: 'deferred_to_next',
        endedAt: '2026-12-07',
      },
      readiness: null,
      interest: null,
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);

    expect(screen.getByText(/moved to a later class/i)).toBeInTheDocument();
    // An admin is already placing them; a join button would be the wrong act.
    expect(screen.queryByRole('button', { name: /join the list/i })).not.toBeInTheDocument();
  });

  it('prefers a live place on the list over an enrolment that ended earlier', () => {
    mine = {
      enrollment: null,
      endedEnrollment: {
        cohortId: 'c1',
        cohortName: 'Autumn 2026',
        status: 'withdrawn',
        withdrawnReason: 'stopped_attending',
        endedAt: '2026-11-01',
      },
      readiness: null,
      interest: {
        status: 'waiting',
        expressedAt: '2026-11-20',
        expiresAt: '2027-05-19',
      },
      confirmed: false,
      confirmedAt: null,
    };
    render(<MembershipPage />);

    // Waiting for the next intake is the more current fact about her.
    expect(screen.getByText(/You are on the list for the next class/)).toBeInTheDocument();
    expect(screen.queryByText(/You are no longer in/)).not.toBeInTheDocument();
  });

  it('renders an empty state to a membership admin when there are no cohorts', () => {
    hasMembershipAdmin = true;
    cohorts = [];
    render(<MembershipPage />);
    expect(screen.getByText(/No cohorts yet/)).toBeInTheDocument();
  });
});
