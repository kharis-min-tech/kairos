import type {
  BackfillCandidatePage,
  BackfillMatchResult,
  BackfillRecordResult,
  ApiResponse,
  AuthTokens,
  LoginRequest,
  LoginResponse,
  MemberProfile,
  MfaBackupCodes,
  MfaCodeRequest,
  MfaConfirmResponse,
  MfaEnrolmentStart,
  MfaPasswordRequest,
  MfaStatus,
  MfaVerifyResponse,
  SignupRequest,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  VerifyEmailRequest,
  RefreshRequest,
  OAuthConnection,
  OAuthClientSummary,
  OAuthClientWithSecret,
  OAuthClientGrantRow,
  OAuthClientActivityRow,
  CreateOAuthClientRequest,
  UpdateOAuthClientRequest,
  OAuthAuthorizeParams,
  OAuthAuthorizeContextResponse,
  OAuthAuthorizeDecisionResponse,
  OAuthAppConnection,
  OAuthConfirmLinkRequest,
  OAuthProviderId,
  CompleteOAuthProfileRequest,
  CreateBranchRequest,
  UpdateBranchRequest,
  CreateRegionRequest,
  UpdateRegionRequest,
  GetLeadershipParams,
  AssignLeadershipRequest,
  UpdateMemberRequest,
  ApproveMemberRequest,
  AssignRoleRequest,
  MemberListParams,
  MemberWithBranchProtected,
  MemberDetailProtected,
  UpsertHealthRecordRequest,
  HealthRecordResponse,
  UnguardedMinorListResponse,
  DormantMinorListResponse,
  MinorsQueueParams,
  MemberGuardianLink,
  LinkGuardianRequest,
  ReviewMinorRequest,
  CreateFellowshipRequest,
  UpdateFellowshipRequest,
  CreateFellowshipMeetingRequest,
  RecordAttendanceRequest,
  ListFellowshipFollowupsParams,
  CreateFellowshipFollowupRequest,
  UpdateFellowshipFollowupRequest,
  CreateDepartmentFollowupRequest,
  UpdateDepartmentFollowupRequest,
  FellowshipListParams,
  AddFellowshipMemberRequest,
  CreateJoinRequestRequest,
  ReviewJoinRequestRequest,
  PaginatedResponse,
  PageParams,
  AdminDashboardStats,
  BranchDashboardStats,
  MemberDashboardStats,
  FellowshipDashboardStats,
  CreateMemberRequest,
  CreateMemberResponse,
  ChangePasswordRequest,
  ReportsMemberGrowth,
  ReportsAttendanceTrend,
  ReportsFellowshipActivity,
  SwitchActiveBranchResponse,
  // New Believers
  NewBelieverEnrollment,
  NewBelieverEnrollmentDetail,
  NewBelieverEnrollmentWithMember,
  NewBelieverSession,
  NewBelieverAttendanceWithMember,
  NewBelieverHealthSummary,
  CreateEnrollmentRequest,
  UpdateEnrollmentRequest,
  RemoveEnrollmentRequest,
  EnrollmentListParams,
  NewBelieverEnrollmentListResponse,
  BulkAdvanceEnrollmentsRequest,
  MentorFollowupItem,
  CreateMentorFollowupRequest,
  NewBelieverHats,
  BulkAdvanceEnrollmentsResult,
  CreateNewBelieverSessionRequest,
  UpdateNewBelieverSessionRequest,
  RecordNewBelieverAttendanceRequest,
  SessionListParams,
  // Forms & Data Capture
  FormSubmission,
  SubmitFormRequest,
  FormMemberSearchParams,
  FormMemberSearchResult,
  ListFormSubmissionsParams,
  UpdateFormSubmissionRequest,
  ExportFormSubmissionsParams,
  DormantAttendee,
  ListDormantAttendeesParams,
  ArchiveAttendeesRequest,
  MintUploadUrlRequest,
  MintUploadUrlResponse,
  ArchiveAttendeesResult,
  DormantVisitor,
  ListDormantVisitorsParams,
  FormsCapabilities,
  // Me / Leadership
  MeActivityItem,
  MeApprovalItem,
  MeFollowupItem,
  FollowupQueueRow,
  DueFollowupRow,
  AssignFollowupRequest,
  FollowupAssignment,
  FollowupAssignmentQueueParams,
  FollowupAssignmentQueueRow,
  FollowupAssignmentCandidate,
  MeHomeResponse,
  MeLeadershipResponse,
  ListNotificationPreferencesResponse,
  NotificationPreferencePayload,
  UpdateNotificationPreferenceRequest,
  ListMyAuditLogResponse,
  ListMyConsentResponse,
  ConsentStatus,
  RecordConsentRequest,
  DeleteAccountRequest,
  MyDataExport,
  // Branch role management
  BranchRoleAssignment,
  AssignBranchRoleRequest,
  // Attendance
  CreateServiceRequest,
  UpdateServiceRequest,
  ServiceListParams,
  ServiceSummary,
  ServiceWithDetail,
  RosterParams,
  RosterResponse,
  RecordServiceAttendanceRequest,
  RecordAttendanceResult,
  RotaInstanceListResponse,
  RotaInstanceStatus,
  ServiceAttendanceResponse,
  ServiceAttendanceStatus,
  SelfCheckInResult,
  SelfCheckInCandidate,
  QrTokenPayload,
  SelfCheckInQrRequest,
  AttendanceTrendPoint,
  AttendanceTrendsParams,
  MissingMember,
  MissingMembersParams,
  BranchAttendanceRate,
  BranchAttendanceParams,
  AttendanceSummary,
  AttendanceSummaryParams,
  CohortDiffRequest,
  CohortDiffResult,
  MyAttendanceSnapshot,
  DepartmentAttendanceReport,
  FellowshipAttendanceReport,
  AttendanceHeatmap,
  AttendanceHeatmapParams,
  FrequencyBucketReport,
  FrequencyBucketParams,
  FirstTimeReturningPoint,
  FirstTimeReturningParams,
} from '@kairos/types';

import type {
  FormType,
  MemberFollowupHistoryItem,
  ConcernInboxItem,
} from '@kairos/types';

import type {
  MembershipClassDay,
  MembershipCohort,
  MembershipCohortSummary,
  MembershipInterest,
  MembershipInterestWithMember,
  MembershipSession,
  MembershipEnrollment,
  MembershipEnrollmentWithMember,
  MembershipEndedEnrollment,
  MembershipEnrollmentDetail,
  MembershipGraduationReadiness,
  MembershipBranchViewResponse,
  MembershipBranchViewParams,
  MyGiftAidStatus,
  GiftAidDeclaration,
  GiftAidDeclarationRequest,
  PublicGiftAidDeclarationRequest,
  RecordGiftAidWithdrawalRequest,
  GiftAidDeclarationTextResponse,
  PilotRequirementsResponse,
  SubmitPilotInterestRequest,
  GiftAidListParams,
  GiftAidRegisterRow,
  GiftAidStats,
  GiftAidStatus,
  CreateMembershipCohortRequest,
  UpdateMembershipCohortRequest,
  UpsertMembershipSessionRequest,
  AdmitMembersRequest,
  ListMembershipInterestQuery,
  SaveMembershipSessionRecordsRequest,
  RecordFinalTestRequest,
  RecordInductionRequest,
  GraduateMembersRequest,
  WithdrawMembershipEnrollmentRequest,
  MembershipCohortStatus,
  MembershipEnrollmentStatus,
} from '@kairos/types';

import type {
  Branch,
  BranchWithRegion,
  BranchLocation,
  Region,
  BranchLeadershipWithMember,
  Member,
  MemberRole,
  MemberRoleWithDetails,
  RoleCatalogEntry,
  Fellowship,
  FellowshipWithBranch,
  FellowshipMeeting,
  FellowshipMember,
  FellowshipMemberWithDetails,
  FellowshipMeetingAttendance,
  FellowshipJoinRequest,
  FellowshipJoinRequestWithMember,
  MyFellowshipJoinRequest,
  MyChild,
  AddMyChildRequest,
  FellowshipFollowup,
  CreateBranchFollowupRequest,
  UpdateBranchFollowupRequest,
  FellowshipFollowupWithDetails,
  Department,
  BranchDepartment,
  BranchDepartmentWithDetails,
  DepartmentMember,
  DepartmentMemberWithDetails,
  DepartmentJoinRequest,
  DepartmentJoinRequestWithMember,
  MyDepartmentJoinRequest,
  DepartmentFollowup,
  DepartmentFollowupWithDetails,
  OverdueFollowupRow,
  DepartmentUniformOutfit,
  DepartmentUniformSchedule,
  DepartmentUniformScheduleWithOutfit,
  RotaTemplate,
  RotaTemplateWithSummary,
  RotaTemplateSlot,
  RotaPoolMember,
  RotaPoolMemberWithDetails,
  RotaInstance,
  RotaAssignment,
  RotaAssignmentWithDetails,
  RotaSwapRequest,
  RotaSwapRequestWithDetails,
} from '@kairos/types';

import { ApiClient } from './client';

/**
 * Forward page/limit on PRESENCE, not truthiness.
 *
 * `if (params?.page)` drops `page: 0`, so a caller's off-by-one bug became a
 * silent page 1 instead of the 400 the server owes them. Sixteen call sites
 * in this file hand-rolled that test. Present-but-invalid must reach the
 * server and be rejected there.
 */
function setPaging(qs: URLSearchParams, params?: { page?: number; limit?: number }): void {
  if (params?.page !== undefined) qs.set('page', String(params.page));
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
}

export function createApiClient(
  baseUrl: string,
  getToken?: () => string | null,
  options?: {
    getRefreshToken?: () => string | null;
    onTokenRefreshed?: (accessToken: string, refreshToken: string) => void;
    onAuthFailure?: () => void;
  },
) {
  const client = new ApiClient({ baseUrl, getToken, ...options });

  return {
    auth: {
      signup: (data: SignupRequest) =>
        client.post<ApiResponse<{ member: MemberProfile; verificationToken?: string }>>('/api/auth/signup', data),
      login: (data: LoginRequest) =>
        client.post<ApiResponse<LoginResponse>>('/api/auth/login', data),
      refresh: (data: RefreshRequest) =>
        client.post<ApiResponse<AuthTokens>>('/api/auth/refresh', data),
      verifyEmail: (data: VerifyEmailRequest) =>
        client.post<ApiResponse<void>>('/api/auth/verify-email', data),
      forgotPassword: (data: ForgotPasswordRequest) =>
        client.post<ApiResponse<{ resetToken?: string }>>('/api/auth/forgot-password', data),
      resetPassword: (data: ResetPasswordRequest) =>
        client.post<ApiResponse<void>>('/api/auth/reset-password', data),
      /**
       * Returns a fresh token pair. A password change revokes every session
       * the member has, so a caller that ignores these is signed out at its
       * next refresh.
       */
      changePassword: (data: ChangePasswordRequest) =>
        client.post<ApiResponse<AuthTokens>>('/api/auth/change-password', data),
      requestEmailChange: (data: { currentPassword: string; newEmail: string }) =>
        client.post<ApiResponse<void>>('/api/auth/email-change', data),
      confirmEmailChange: (data: { token: string }) =>
        client.post<ApiResponse<void>>('/api/auth/email-change/confirm', data),
      undoEmailChange: (data: { token: string }) =>
        client.post<ApiResponse<{ resetToken: string }>>('/api/auth/email-change/undo', data),
      completeOauthProfile: (data: CompleteOAuthProfileRequest) =>
        client.post<ApiResponse<{ member: MemberProfile }>>(
          '/api/auth/complete-oauth-profile',
          data,
        ),
      oauth: {
        /**
         * Compose a top-level redirect URL to the provider handshake. NOT a
         * fetch — callers `window.location.assign(...)` this. Kept here so
         * base-URL construction lives with the rest of the auth surface.
         */
        startUrl: (
          provider: OAuthProviderId,
          returnTo?: string,
          client?: 'mobile',
        ) => {
          const parts = [
            returnTo ? `returnTo=${encodeURIComponent(returnTo)}` : '',
            client ? `client=${client}` : '',
          ].filter(Boolean);
          const qs = parts.length ? `?${parts.join('&')}` : '';
          return `${baseUrl.replace(/\/$/, '')}/api/auth/oauth/${provider}/start${qs}`;
        },
        listConnections: () =>
          client.get<ApiResponse<OAuthConnection[]>>('/api/auth/oauth/connections'),
        disconnect: (provider: OAuthProviderId) =>
          client.delete<ApiResponse<OAuthConnection[]>>(`/api/auth/oauth/connections/${provider}`),
        confirmLink: (data: OAuthConfirmLinkRequest) =>
          client.post<ApiResponse<LoginResponse>>('/api/auth/oauth/confirm-link', data),
      },

      /**
       * The TOTP second factor.
       *
       * Split in two by which credential the call is made with, because the
       * same endpoint accepts both and getting it wrong is silent. The plain
       * methods use the stored session (a member managing MFA in settings).
       * The `*WithChallenge` methods use the short-lived pre-MFA token from
       * `LoginResponse.mfa`, for a caller who has no session yet and whose
       * whole purpose is to get one.
       */
      mfa: {
        status: () => client.get<ApiResponse<MfaStatus>>('/api/auth/mfa/status'),
        enrol: () => client.post<ApiResponse<MfaEnrolmentStart>>('/api/auth/mfa/enrol'),
        confirm: (data: MfaCodeRequest) =>
          client.post<ApiResponse<MfaConfirmResponse>>('/api/auth/mfa/confirm', data),
        disable: (data: MfaPasswordRequest) =>
          client.post<ApiResponse<MfaStatus>>('/api/auth/mfa/disable', data),
        regenerateBackupCodes: (data: MfaPasswordRequest) =>
          client.post<ApiResponse<MfaBackupCodes>>('/api/auth/mfa/backup-codes', data),

        /** Mid-sign-in: the cutover caught an unenrolled privileged member. */
        enrolWithChallenge: (challengeToken: string) =>
          client.postWithToken<ApiResponse<MfaEnrolmentStart>>(
            '/api/auth/mfa/enrol',
            undefined,
            challengeToken,
          ),
        confirmWithChallenge: (data: MfaCodeRequest, challengeToken: string) =>
          client.postWithToken<ApiResponse<MfaConfirmResponse>>(
            '/api/auth/mfa/confirm',
            data,
            challengeToken,
          ),
        /** The ordinary challenge: a factor exists, produce a code from it. */
        verify: (data: MfaCodeRequest, challengeToken: string) =>
          client.postWithToken<ApiResponse<MfaVerifyResponse>>(
            '/api/auth/mfa/verify',
            data,
            challengeToken,
          ),
      },
    },

    /**
     * Kairos as an OAuth2 / OIDC authorization server. These are the
     * first-party surfaces (consent screen, the member's authorised apps and
     * the admin client registry); other apps use the protocol endpoints
     * directly and never go through this client.
     */
    oauthServer: {
      authorizeContext: (params: OAuthAuthorizeParams) =>
        client.get<ApiResponse<OAuthAuthorizeContextResponse>>(
          `/api/oauth/authorize/context?${new URLSearchParams(
            Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][],
          )}`,
        ),
      authorizeDecision: (params: OAuthAuthorizeParams, approve: boolean) =>
        client.post<ApiResponse<OAuthAuthorizeDecisionResponse>>('/api/oauth/authorize/decision', {
          ...params,
          approve,
        }),
      listConnections: () => client.get<ApiResponse<OAuthAppConnection[]>>('/api/oauth/connections'),
      revokeConnection: (grantId: string) =>
        client.delete<ApiResponse<{ revoked: boolean }>>(
          `/api/oauth/connections/${encodeURIComponent(grantId)}`,
        ),
      clients: {
        list: () => client.get<ApiResponse<OAuthClientSummary[]>>('/api/oauth/clients'),
        get: (id: string) =>
          client.get<ApiResponse<OAuthClientSummary>>(`/api/oauth/clients/${encodeURIComponent(id)}`),
        create: (data: CreateOAuthClientRequest) =>
          client.post<ApiResponse<OAuthClientWithSecret>>('/api/oauth/clients', data),
        update: (id: string, data: UpdateOAuthClientRequest) =>
          client.patch<ApiResponse<OAuthClientSummary>>(
            `/api/oauth/clients/${encodeURIComponent(id)}`,
            data,
          ),
        rotateSecret: (id: string) =>
          client.post<ApiResponse<{ client: OAuthClientSummary; clientSecret: string }>>(
            `/api/oauth/clients/${encodeURIComponent(id)}/rotate-secret`,
          ),
        expirePreviousSecret: (id: string) =>
          client.post<ApiResponse<OAuthClientSummary>>(
            `/api/oauth/clients/${encodeURIComponent(id)}/expire-previous-secret`,
          ),
        grants: (id: string) =>
          client.get<ApiResponse<OAuthClientGrantRow[]>>(
            `/api/oauth/clients/${encodeURIComponent(id)}/grants`,
          ),
        revokeAll: (id: string) =>
          client.post<ApiResponse<{ revoked: number }>>(
            `/api/oauth/clients/${encodeURIComponent(id)}/revoke-all`,
          ),
        activity: (id: string) =>
          client.get<ApiResponse<OAuthClientActivityRow[]>>(
            `/api/oauth/clients/${encodeURIComponent(id)}/activity`,
          ),
        delete: (id: string) =>
          client.delete<ApiResponse<{ deleted: boolean }>>(`/api/oauth/clients/${encodeURIComponent(id)}`),
      },
    },

    /**
     * The onboarding backfill: recording class completions that predate
     * Kairos. Not the ongoing path — a cohort that graduates in Kairos, and a
     * New Believer advanced to `completed`, are both already certified by
     * their own flows.
     */
    backfill: {
      candidates: (params: {
        branchId: string;
        class: 'new-believers' | 'membership';
        search?: string;
        page?: number;
        limit?: number;
      }) => {
        const q = new URLSearchParams({
          branchId: params.branchId,
          class: params.class,
        });
        if (params.search) q.set('search', params.search);
        if (params.page !== undefined) q.set('page', String(params.page));
        if (params.limit !== undefined) q.set('limit', String(params.limit));
        return client.get<ApiResponse<BackfillCandidatePage>>(
          `/api/backfill/candidates?${q.toString()}`,
        );
      },
      match: (body: {
        branchId: string;
        class: 'new-believers' | 'membership';
        lines: string[];
      }) => client.post<ApiResponse<BackfillMatchResult>>('/api/backfill/match', body),
      record: (body: {
        branchId: string;
        class: 'new-believers' | 'membership';
        memberIds: string[];
        completedAt: string | null;
      }) => client.post<ApiResponse<BackfillRecordResult>>('/api/backfill/record', body),
    },

    branches: {
      /**
       * Every active branch, with no grant filtering and no auth. For the two
       * screens that genuinely precede a session: signup, and
       * complete-profile. Anywhere inside the app, use `list` or
       * `listWritable` — a picker fed from here offers branches the server
       * will refuse.
       */
      listPublic: () =>
        client.get<ApiResponse<BranchWithRegion[]>>('/api/public/branches'),
      /** The branches the caller can see: their own, plus any they hold. */
      list: () =>
        client.get<ApiResponse<BranchWithRegion[]>>('/api/branches'),
      /**
       * Every branch with coordinates, church-wide, for the fellowship map.
       * Authenticated but not grant-filtered, because a member with no grant
       * would otherwise see one pin. Carries no member data.
       */
      locations: () =>
        client.get<ApiResponse<BranchLocation[]>>('/api/branches/locations'),
      /**
       * The branches the caller may write in. For any picker that feeds a
       * create or an edit, so an ungranted member is not offered their own
       * branch and then refused by the server.
       */
      listWritable: () =>
        client.get<ApiResponse<BranchWithRegion[]>>('/api/branches/writable'),
      get: (id: string) =>
        client.get<ApiResponse<Branch>>(`/api/branches/${encodeURIComponent(id)}`),
      create: (data: CreateBranchRequest) =>
        client.post<ApiResponse<Branch>>('/api/branches', data),
      update: (id: string, data: UpdateBranchRequest) =>
        client.patch<ApiResponse<Branch>>(`/api/branches/${encodeURIComponent(id)}`, data),
      delete: (id: string) =>
        client.delete<ApiResponse<void>>(`/api/branches/${encodeURIComponent(id)}`),
    },

    regions: {
      list: () =>
        client.get<ApiResponse<Region[]>>('/api/branches/regions'),
      create: (data: CreateRegionRequest) =>
        client.post<ApiResponse<Region>>('/api/branches/regions', data),
      update: (id: string, data: UpdateRegionRequest) =>
        client.patch<ApiResponse<Region>>(`/api/branches/regions/${encodeURIComponent(id)}`, data),
      delete: (id: string) =>
        client.delete<ApiResponse<void>>(`/api/branches/regions/${encodeURIComponent(id)}`),
    },

    leadership: {
      list: (branchId: string, params?: GetLeadershipParams) => {
        const qs = new URLSearchParams();
        if (params?.includeHistory) qs.set('includeHistory', 'true');
        const query = qs.toString();
        return client.get<ApiResponse<BranchLeadershipWithMember[]>>(`/api/branches/${encodeURIComponent(branchId)}/leadership${query ? `?${query}` : ''}`);
      },
      assign: (branchId: string, data: AssignLeadershipRequest) =>
        client.post<ApiResponse<BranchLeadershipWithMember>>(`/api/branches/${encodeURIComponent(branchId)}/leadership`, data),
      remove: (branchId: string, leadershipId: string) =>
        client.delete<ApiResponse<void>>(`/api/branches/${encodeURIComponent(branchId)}/leadership/${encodeURIComponent(leadershipId)}`),
    },

    branchRoles: {
      // Branch System Admin assignment management. Gated by:
      //   list   → requireBranchAdmin (any branch admin can view)
      //   assign → requireBranchSystemAdmin
      //   revoke → requireBranchSystemAdmin (+ last-active-BSA lockout guard)
      list: (branchId: string) =>
        client.get<ApiResponse<BranchRoleAssignment[]>>(`/api/branches/${encodeURIComponent(branchId)}/roles`),
      assign: (branchId: string, data: AssignBranchRoleRequest) =>
        client.post<ApiResponse<BranchRoleAssignment>>(`/api/branches/${encodeURIComponent(branchId)}/roles`, data),
      revoke: (branchId: string, assignmentId: string) =>
        client.delete<ApiResponse<BranchRoleAssignment>>(`/api/branches/${encodeURIComponent(branchId)}/roles/${encodeURIComponent(assignmentId)}`),
    },

    members: {
      list: (params?: MemberListParams) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.search) qs.set('search', params.search);
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.approvalStatus) qs.set('approvalStatus', params.approvalStatus);
        if (params?.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        if (params?.memberType) qs.set('memberType', params.memberType);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<MemberWithBranchProtected>>>(`/api/members${query ? `?${query}` : ''}`);
      },
      get: (id: string) =>
        client.get<ApiResponse<MemberDetailProtected>>(`/api/members/${encodeURIComponent(id)}`),
      update: (id: string, data: UpdateMemberRequest) =>
        client.patch<ApiResponse<Member>>(`/api/members/${encodeURIComponent(id)}`, data),
      approve: (id: string, data: ApproveMemberRequest) =>
        client.post<ApiResponse<Member>>(`/api/members/${encodeURIComponent(id)}/approve`, data),
      deactivate: (id: string) =>
        client.delete<ApiResponse<Member>>(`/api/members/${encodeURIComponent(id)}`),
      create: (data: CreateMemberRequest) =>
        client.post<ApiResponse<CreateMemberResponse>>('/api/members', data),
      importCsv: (file: File) =>
        client.postForm<ApiResponse<{ imported: number; errors: string[] }>>('/api/members/import', file),
      exportCsv: () =>
        client.getBlob('/api/members/export'),
      reactivate: (id: string) =>
        client.post<ApiResponse<Member>>(`/api/members/${encodeURIComponent(id)}/reactivate`, {}),
      /** Admin only. Clears a locked-out member's second factor. */
      resetMfa: (id: string) =>
        client.post<ApiResponse<{ hadFactor: boolean }>>(
          `/api/members/${encodeURIComponent(id)}/mfa-reset`,
          {},
        ),
      /**
       * Set or clear the membership-class certification.
       *
       * Two arguments since migration 0073 split the signal from the date.
       * `completed: true` with `completedAt: null` is the legitimate "they sat
       * the class, nobody recorded when"; `completed: false` clears it. The
       * date alone used to carry both meanings, so a caller that forgot it
       * silently un-certified somebody.
       */
      setMembershipClass: (
        id: string,
        completion: { completed: boolean; completedAt?: string | null },
      ) =>
        client.post<ApiResponse<Member>>(
          `/api/members/${encodeURIComponent(id)}/membership-class`,
          { completed: completion.completed, completedAt: completion.completedAt ?? null },
        ),
      stats: (id: string) =>
        client.get<ApiResponse<MemberDashboardStats>>(`/api/members/${encodeURIComponent(id)}/stats`),
      followupHistory: (id: string) =>
        client.get<ApiResponse<MemberFollowupHistoryItem[]>>(
          `/api/members/${encodeURIComponent(id)}/followups`,
        ),
      me: () =>
        client.get<ApiResponse<Member>>('/api/members/me'),
      switchActiveBranch: (id: string) =>
        client.patch<ApiResponse<SwitchActiveBranchResponse>>(`/api/members/${encodeURIComponent(id)}/active-branch`, {}),
      getHealthRecord: (id: string) =>
        client.get<ApiResponse<HealthRecordResponse>>(`/api/members/${encodeURIComponent(id)}/health-record`),
      upsertHealthRecord: (id: string, data: UpsertHealthRecordRequest) =>
        client.put<ApiResponse<HealthRecordResponse>>(`/api/members/${encodeURIComponent(id)}/health-record`, data),
      listUnguardedMinors: (params?: MinorsQueueParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.page !== undefined) qs.set('page', String(params.page));
        if (params?.limit !== undefined) qs.set('limit', String(params.limit));
        const query = qs.toString();
        return client.get<ApiResponse<UnguardedMinorListResponse>>(`/api/members/safeguarding/unguarded-minors${query ? `?${query}` : ''}`);
      },
      listDormantMinors: (params?: MinorsQueueParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.page !== undefined) qs.set('page', String(params.page));
        if (params?.limit !== undefined) qs.set('limit', String(params.limit));
        const query = qs.toString();
        return client.get<ApiResponse<DormantMinorListResponse>>(`/api/members/safeguarding/dormant-minors${query ? `?${query}` : ''}`);
      },
      reviewMinor: (id: string, data: ReviewMinorRequest) =>
        client.post<ApiResponse<{ id: string }>>(`/api/members/safeguarding/dormant-minors/${encodeURIComponent(id)}/review`, data),
      /**
       * Guardian links: who is responsible for a member.
       *
       * These three routes existed on the API, properly gated and audited, and
       * were unreachable from either client because this namespace did not
       * exist. So the safeguarding page listed children with no guardian and
       * offered no way to attach one, and the parents' screen told people to
       * ask their branch admin, who had no screen to do it on.
       */
      guardians: {
        list: (memberId: string) =>
          client.get<ApiResponse<MemberGuardianLink[]>>(
            `/api/members/${encodeURIComponent(memberId)}/guardians`,
          ),
        attach: (memberId: string, data: LinkGuardianRequest) =>
          client.post<ApiResponse<MemberGuardianLink | null>>(
            `/api/members/${encodeURIComponent(memberId)}/guardians`,
            data,
          ),
        /**
         * Keyed by the GUARDIAN's member id, not the link id, matching the
         * route. Detach deactivates the row rather than deleting it: grant
         * resolution filters on `isActive`, so flipping the flag is what
         * actually revokes the adult's access to the child's record, and
         * destroying who once held it is the opposite of what a safeguarding
         * audit needs.
         */
        detach: (memberId: string, guardianMemberId: string) =>
          client.delete<ApiResponse<{ id: string } | null>>(
            `/api/members/${encodeURIComponent(memberId)}/guardians/${encodeURIComponent(guardianMemberId)}`,
          ),
      },
      roles: {
        // `RoleCatalogEntry`, not an inline shape. The inline one predated
        // `scopeKind` and was the reason neither client could tell a
        // church-wide role from a branch one: the field was absent from the
        // type, so adding it to the response changed nothing a caller could
        // see.
        listAll: () => client.get<ApiResponse<RoleCatalogEntry[]>>('/api/members/roles'),
        list: (memberId: string) =>
          client.get<ApiResponse<MemberRoleWithDetails[]>>(`/api/members/${encodeURIComponent(memberId)}/roles`),
        assign: (memberId: string, data: AssignRoleRequest) =>
          client.post<ApiResponse<MemberRole>>(`/api/members/${encodeURIComponent(memberId)}/roles`, data),
        remove: (memberId: string, roleAssignmentId: string) =>
          client.delete<ApiResponse<MemberRole>>(`/api/members/${encodeURIComponent(memberId)}/roles/${encodeURIComponent(roleAssignmentId)}`),
      },
    },

    fellowships: {
      list: (params?: FellowshipListParams) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.fellowshipType) qs.set('fellowshipType', params.fellowshipType);
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.memberId) qs.set('memberId', params.memberId);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<FellowshipWithBranch>>>(`/api/fellowships${query ? `?${query}` : ''}`);
      },
      map: () =>
        client.get<ApiResponse<FellowshipWithBranch[]>>('/api/fellowships/map'),
      get: (id: string) =>
        client.get<ApiResponse<FellowshipWithBranch>>(`/api/fellowships/${encodeURIComponent(id)}`),
      create: (data: CreateFellowshipRequest) =>
        client.post<ApiResponse<Fellowship>>('/api/fellowships', data),
      update: (id: string, data: UpdateFellowshipRequest) =>
        client.patch<ApiResponse<Fellowship>>(`/api/fellowships/${encodeURIComponent(id)}`, data),
      delete: (id: string) =>
        client.delete<ApiResponse<void>>(`/api/fellowships/${encodeURIComponent(id)}`),
      stats: (fellowshipId: string) =>
        client.get<ApiResponse<{
          fellowship: { id: string; name: string; branchName: string | null };
          members: { total: number; active: number; inactive: number };
          meetings: { last90d: number; byWeek: Array<{ week: string; count: number }> };
          followups: { total: number; open: number; closed: number };
          joinRequests: { recent30d: number; pending: number };
        }>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/stats`),
      members: {
        list: (fellowshipId: string) =>
          client.get<ApiResponse<FellowshipMemberWithDetails[]>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/members`),
        add: (fellowshipId: string, data: AddFellowshipMemberRequest) =>
          client.post<ApiResponse<FellowshipMember>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/members`, data),
        remove: (fellowshipId: string, memberId: string) =>
          client.delete<ApiResponse<FellowshipMember>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/members/${encodeURIComponent(memberId)}`),
      },
      joinRequests: {
        create: (fellowshipId: string, data: CreateJoinRequestRequest) =>
          client.post<ApiResponse<FellowshipJoinRequest>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/join-requests`, data),
        /** The caller's own applications. `list` below is the leader's view. */
        listMine: () =>
          client.get<ApiResponse<MyFellowshipJoinRequest[]>>(`/api/fellowships/me/join-requests`),
        list: (fellowshipId: string) =>
          client.get<ApiResponse<FellowshipJoinRequestWithMember[]>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/join-requests`),
        review: (fellowshipId: string, requestId: string, data: ReviewJoinRequestRequest) =>
          client.patch<ApiResponse<FellowshipJoinRequest>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/join-requests/${encodeURIComponent(requestId)}`, data),
      },
      meetings: {
        list: (fellowshipId: string, params?: PageParams) => {
          const qs = new URLSearchParams();
          setPaging(qs, params);
          const q = qs.toString();
          return client.get<ApiResponse<PaginatedResponse<FellowshipMeeting>>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/meetings${q ? `?${q}` : ''}`,
          );
        },
        get: (fellowshipId: string, meetingId: string) =>
          client.get<ApiResponse<FellowshipMeeting>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/meetings/${encodeURIComponent(meetingId)}`,
          ),
        create: (fellowshipId: string, data: CreateFellowshipMeetingRequest) =>
          client.post<ApiResponse<FellowshipMeeting>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/meetings`, data),
        update: (fellowshipId: string, meetingId: string, data: Partial<CreateFellowshipMeetingRequest>) =>
          client.patch<ApiResponse<FellowshipMeeting>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/meetings/${encodeURIComponent(meetingId)}`, data),
      },
      attendance: {
        record: (fellowshipId: string, meetingId: string, data: RecordAttendanceRequest) =>
          client.post<ApiResponse<void>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/meetings/${encodeURIComponent(meetingId)}/attendance`, data),
        get: (fellowshipId: string, meetingId: string) =>
          client.get<ApiResponse<FellowshipMeetingAttendance[]>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/meetings/${encodeURIComponent(meetingId)}/attendance`),
        summary: (fellowshipId: string) =>
          client.get<ApiResponse<unknown[]>>(`/api/fellowships/${encodeURIComponent(fellowshipId)}/attendance/summary`),
      },
      followups: {
        listForFellowship: (fellowshipId: string, params?: ListFellowshipFollowupsParams) => {
          const qs = new URLSearchParams();
          if (params?.limit) qs.set('limit', String(params.limit));
          if (params?.days) qs.set('days', String(params.days));
          if (params?.memberId) qs.set('memberId', params.memberId);
          const query = qs.toString();
          return client.get<ApiResponse<FellowshipFollowupWithDetails[]>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/followups${query ? `?${query}` : ''}`,
          );
        },
        listOverdue: (fellowshipId: string, days?: number) => {
          const qs = new URLSearchParams();
          if (days !== undefined) qs.set('days', String(days));
          const query = qs.toString();
          return client.get<ApiResponse<OverdueFollowupRow[]>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/followups/overdue${query ? `?${query}` : ''}`,
          );
        },
        listForMember: (fellowshipId: string, memberId: string) =>
          client.get<ApiResponse<FellowshipFollowupWithDetails[]>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/members/${encodeURIComponent(memberId)}/followups`,
          ),
        create: (
          fellowshipId: string,
          memberId: string,
          data: CreateFellowshipFollowupRequest,
        ) =>
          client.post<ApiResponse<FellowshipFollowup>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/members/${encodeURIComponent(memberId)}/followups`,
            data,
          ),
        update: (
          fellowshipId: string,
          followupId: string,
          data: UpdateFellowshipFollowupRequest,
        ) =>
          client.patch<ApiResponse<FellowshipFollowup>>(
            `/api/fellowships/${encodeURIComponent(fellowshipId)}/followups/${encodeURIComponent(followupId)}`,
            data,
          ),
        // No `delete`. Follow-ups are corrected, never destroyed (12/12/2026):
        // a welfare or safeguarding concern lives on one of these rows and the
        // route this called let a fellowship leader erase it outright. Use
        // `update`.
      },
    },

    departments: {
      // Global catalogue
      listGlobal: () =>
        client.get<ApiResponse<Department[]>>('/api/departments/global'),
      createGlobal: (data: { departmentName: string; description?: string | null; iconKey?: string | null }) =>
        client.post<ApiResponse<Department>>('/api/departments/global', data),
      updateGlobal: (id: string, data: Partial<{ departmentName: string; description: string | null; iconKey: string | null; isActive: boolean }>) =>
        client.patch<ApiResponse<Department>>(`/api/departments/global/${encodeURIComponent(id)}`, data),

      // Member-facing aggregation
      mine: () =>
        client.get<ApiResponse<BranchDepartmentWithDetails[]>>('/api/departments/mine'),

      // Branch department CRUD
      list: (params?: { page?: number; limit?: number; branchId?: string; departmentId?: string; memberId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.departmentId) qs.set('departmentId', params.departmentId);
        if (params?.memberId) qs.set('memberId', params.memberId);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<BranchDepartmentWithDetails>>>(`/api/departments${query ? `?${query}` : ''}`);
      },
      get: (id: string) =>
        client.get<ApiResponse<BranchDepartmentWithDetails>>(`/api/departments/${encodeURIComponent(id)}`),
      create: (data: {
        branchId: string;
        departmentId: string;
        leadMemberId: string;
        deputyMemberId?: string | null;
        description?: string | null;
        startDate?: string;
      }) =>
        client.post<ApiResponse<BranchDepartment>>('/api/departments', data),
      update: (id: string, data: Partial<{ leadMemberId: string; deputyMemberId: string | null; description: string | null; endDate: string | null; isActive: boolean }>) =>
        client.patch<ApiResponse<BranchDepartment>>(`/api/departments/${encodeURIComponent(id)}`, data),
      deactivate: (id: string) =>
        client.delete<ApiResponse<BranchDepartment>>(`/api/departments/${encodeURIComponent(id)}`),

      // Members
      members: {
        list: (branchDeptId: string) =>
          client.get<ApiResponse<DepartmentMemberWithDetails[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/members`),
        add: (branchDeptId: string, data: { memberId: string; notes?: string | null }) =>
          client.post<ApiResponse<DepartmentMember>>(`/api/departments/${encodeURIComponent(branchDeptId)}/members`, data),
        remove: (branchDeptId: string, memberId: string) =>
          client.delete<ApiResponse<DepartmentMember>>(`/api/departments/${encodeURIComponent(branchDeptId)}/members/${encodeURIComponent(memberId)}`),
      },

      // Join requests / recruitment pipeline
      joinRequests: {
        create: (
          branchDeptId: string,
          data: {
            notes?: string | null;
            experience?: string | null;
            /** Stored on the member, not the request — kept queryable. */
            profession?: string | null;
            declarationAccepted: true;
            signatureName: string;
          },
        ) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(`/api/departments/${encodeURIComponent(branchDeptId)}/join-requests`, data),
        listMine: () =>
          client.get<ApiResponse<MyDepartmentJoinRequest[]>>(`/api/departments/me/join-requests`),
        list: (branchDeptId: string, params?: { stage?: 'open' | 'all' | 'terminal' }) => {
          const qs = new URLSearchParams();
          if (params?.stage) qs.set('stage', params.stage);
          const query = qs.toString();
          return client.get<ApiResponse<DepartmentJoinRequestWithMember[]>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests${query ? `?${query}` : ''}`,
          );
        },
        scheduleInterview: (
          branchDeptId: string,
          requestId: string,
          data: {
            interviewScheduledAt: string;
            interviewFormat: 'in_person' | 'virtual';
            interviewLocation?: string;
            interviewerOneId: string;
            interviewerTwoId?: string;
          },
        ) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/schedule-interview`,
            data,
          ),
        recordInterview: (
          branchDeptId: string,
          requestId: string,
          data: { interviewOutcome: 'pass' | 'fail'; interviewNotes?: string },
        ) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/record-interview`,
            data,
          ),
        extendOffer: (
          branchDeptId: string,
          requestId: string,
          data: { offerExpiresAt?: string; offerMessage?: string; probationDays?: number },
        ) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/extend-offer`,
            data,
          ),
        respondToOffer: (
          branchDeptId: string,
          requestId: string,
          data: { offerResponse: 'accepted' | 'declined' },
        ) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/respond-offer`,
            data,
          ),
        withdraw: (branchDeptId: string, requestId: string) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/withdraw`,
            {},
          ),
        reject: (branchDeptId: string, requestId: string, data: { reviewNotes?: string } = {}) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/reject`,
            data,
          ),
        evaluateProbation: (
          branchDeptId: string,
          requestId: string,
          data: { probationOutcome: 'passed' | 'failed'; probationNotes?: string },
        ) =>
          client.post<ApiResponse<DepartmentJoinRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/join-requests/${encodeURIComponent(requestId)}/evaluate-probation`,
            data,
          ),
      },

      // Followups
      followups: {
        listForDepartment: (branchDeptId: string, params?: { memberId?: string; from?: string; to?: string }) => {
          const qs = new URLSearchParams();
          if (params?.memberId) qs.set('memberId', params.memberId);
          if (params?.from) qs.set('from', params.from);
          if (params?.to) qs.set('to', params.to);
          const query = qs.toString();
          return client.get<ApiResponse<DepartmentFollowupWithDetails[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/followups${query ? `?${query}` : ''}`);
        },
        listOverdue: (branchDeptId: string, days?: number) => {
          const qs = new URLSearchParams();
          if (days !== undefined) qs.set('days', String(days));
          const query = qs.toString();
          return client.get<ApiResponse<OverdueFollowupRow[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/followups/overdue${query ? `?${query}` : ''}`);
        },
        listForMember: (branchDeptId: string, memberId: string) =>
          client.get<ApiResponse<DepartmentFollowupWithDetails[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/members/${encodeURIComponent(memberId)}/followups`),
        create: (
          branchDeptId: string,
          memberId: string,
          data: CreateDepartmentFollowupRequest,
        ) =>
          client.post<ApiResponse<DepartmentFollowup>>(`/api/departments/${encodeURIComponent(branchDeptId)}/members/${encodeURIComponent(memberId)}/followups`, data),
        update: (
          branchDeptId: string,
          followupId: string,
          // Was a hand-rolled Partial of seven fields, which silently omitted
          // every visit-shape field the route has accepted since 0046, so a
          // typed caller could not correct a visit's methods or outcome.
          data: UpdateDepartmentFollowupRequest,
        ) =>
          client.patch<ApiResponse<DepartmentFollowup>>(`/api/departments/${encodeURIComponent(branchDeptId)}/followups/${encodeURIComponent(followupId)}`, data),
        // No `delete` — see the fellowship twin above.
      },

      // Uniforms
      uniforms: {
        listOutfits: (branchDeptId: string, params?: { isActive?: boolean; genderTarget?: string }) => {
          const qs = new URLSearchParams();
          if (params?.isActive !== undefined) qs.set('isActive', String(params.isActive));
          if (params?.genderTarget) qs.set('genderTarget', params.genderTarget);
          const query = qs.toString();
          return client.get<ApiResponse<DepartmentUniformOutfit[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniforms${query ? `?${query}` : ''}`);
        },
        createOutfit: (
          branchDeptId: string,
          data: { name: string; imageUrl: string; genderTarget?: string; notes?: string | null },
        ) =>
          client.post<ApiResponse<DepartmentUniformOutfit>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniforms`, data),
        updateOutfit: (
          branchDeptId: string,
          outfitId: string,
          data: Partial<{ name: string; imageUrl: string; genderTarget: string; notes: string | null; isActive: boolean }>,
        ) =>
          client.patch<ApiResponse<DepartmentUniformOutfit>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniforms/${encodeURIComponent(outfitId)}`, data),
        deactivateOutfit: (branchDeptId: string, outfitId: string) =>
          client.delete<ApiResponse<DepartmentUniformOutfit>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniforms/${encodeURIComponent(outfitId)}`),
        listSchedule: (branchDeptId: string, params?: { from?: string; to?: string }) => {
          const qs = new URLSearchParams();
          if (params?.from) qs.set('from', params.from);
          if (params?.to) qs.set('to', params.to);
          const query = qs.toString();
          return client.get<ApiResponse<DepartmentUniformScheduleWithOutfit[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniform-schedule${query ? `?${query}` : ''}`);
        },
        upcoming: (branchDeptId: string) =>
          client.get<ApiResponse<DepartmentUniformScheduleWithOutfit[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniform-schedule/upcoming`),
        assignSchedule: (
          branchDeptId: string,
          data: { outfitId: string; serviceDate: string; genderTarget?: string; notes?: string | null },
        ) =>
          client.post<ApiResponse<DepartmentUniformSchedule>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniform-schedule`, data),
        removeAssignment: (branchDeptId: string, assignmentId: string) =>
          client.delete<ApiResponse<DepartmentUniformSchedule>>(`/api/departments/${encodeURIComponent(branchDeptId)}/uniform-schedule/${encodeURIComponent(assignmentId)}`),
      },

      // Rota
      rota: {
        // Templates
        listTemplates: (branchDeptId: string, params?: { includeArchived?: boolean }) => {
          const qs = new URLSearchParams();
          if (params?.includeArchived) qs.set('includeArchived', 'true');
          const query = qs.toString();
          return client.get<ApiResponse<RotaTemplateWithSummary[]>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates${query ? `?${query}` : ''}`,
          );
        },
        createTemplate: (
          branchDeptId: string,
          data: { name: string; weekday: number; defaultStartTime?: string | null; notes?: string | null },
        ) =>
          client.post<ApiResponse<RotaTemplate>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates`, data),
        updateTemplate: (
          branchDeptId: string,
          templateId: string,
          data: Partial<{ name: string; weekday: number; defaultStartTime: string | null; notes: string | null; isActive: boolean }>,
        ) =>
          client.patch<ApiResponse<RotaTemplate>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}`, data),
        deactivateTemplate: (branchDeptId: string, templateId: string) =>
          client.delete<ApiResponse<{ id: string }>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}`),

        // Slots
        listSlots: (branchDeptId: string, templateId: string) =>
          client.get<ApiResponse<RotaTemplateSlot[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/slots`),
        createSlot: (
          branchDeptId: string,
          templateId: string,
          data: { roleName: string; positionsRequired?: number; notes?: string | null; sortOrder?: number },
        ) =>
          client.post<ApiResponse<RotaTemplateSlot>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/slots`, data),
        updateSlot: (
          branchDeptId: string,
          templateId: string,
          slotId: string,
          data: Partial<{ roleName: string; positionsRequired: number; notes: string | null; sortOrder: number; isActive: boolean }>,
        ) =>
          client.patch<ApiResponse<RotaTemplateSlot>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/slots/${encodeURIComponent(slotId)}`, data),
        deleteSlot: (branchDeptId: string, templateId: string, slotId: string) =>
          client.delete<ApiResponse<{ id: string }>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/slots/${encodeURIComponent(slotId)}`),

        // Pool
        listPool: (branchDeptId: string, templateId: string) =>
          client.get<ApiResponse<RotaPoolMemberWithDetails[]>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/pool`),
        addPoolMember: (
          branchDeptId: string,
          templateId: string,
          data: { memberId: string; preferredRoleName?: string | null; notes?: string | null },
        ) =>
          client.post<ApiResponse<RotaPoolMember>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/pool`, data),
        removePoolMember: (branchDeptId: string, templateId: string, poolMemberId: string) =>
          client.delete<ApiResponse<{ id: string }>>(`/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/pool/${encodeURIComponent(poolMemberId)}`),

        // Generation
        generate: (
          branchDeptId: string,
          templateId: string,
          data: { weeks: number; startDate: string },
        ) =>
          client.post<ApiResponse<{ instanceCount: number; assignmentCount: number; openSlotCount: number }>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-templates/${encodeURIComponent(templateId)}/generate`,
            data,
          ),

        regenerateInstance: (branchDeptId: string, instanceId: string) =>
          client.post<ApiResponse<{ instanceId: string; assignmentCount: number; openSlotCount: number }>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-instances/${encodeURIComponent(instanceId)}/regenerate`,
            {},
          ),

        rotaStats: (branchDeptId: string, params?: { windowDays?: number }) => {
          const qs = new URLSearchParams();
          if (params?.windowDays != null) qs.set('windowDays', String(params.windowDays));
          const query = qs.toString();
          return client.get<ApiResponse<{
            branchDepartmentId: string;
            windowDays: number;
            upcomingCount: number;
            publishedCount: number;
            draftCount: number;
          }>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-stats${query ? `?${query}` : ''}`,
          );
        },

        // Instances
        listInstances: (
          branchDeptId: string,
          params?: {
            from?: string;
            to?: string;
            status?: RotaInstanceStatus;
            /** Defaults to true server-side; pass false to hide cancellations. */
            includeCancelled?: boolean;
          } & PageParams,
        ) => {
          const qs = new URLSearchParams();
          if (params?.from) qs.set('from', params.from);
          if (params?.to) qs.set('to', params.to);
          if (params?.status) qs.set('status', params.status);
          if (params?.includeCancelled !== undefined) {
            qs.set('includeCancelled', String(params.includeCancelled));
          }
          setPaging(qs, params);
          const query = qs.toString();
          return client.get<ApiResponse<RotaInstanceListResponse>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-instances${query ? `?${query}` : ''}`,
          );
        },
        getInstance: (branchDeptId: string, instanceId: string) =>
          client.get<ApiResponse<RotaInstance & { assignments: RotaAssignmentWithDetails[] }>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-instances/${encodeURIComponent(instanceId)}`,
          ),
        updateInstanceStatus: (
          branchDeptId: string,
          instanceId: string,
          data: { status: 'Draft' | 'Published' | 'Cancelled'; notes?: string | null },
        ) =>
          client.patch<ApiResponse<RotaInstance>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-instances/${encodeURIComponent(instanceId)}`,
            data,
          ),
        updateAssignment: (
          branchDeptId: string,
          instanceId: string,
          assignmentId: string,
          data: Partial<{ memberId: string | null; status: 'Assigned' | 'Confirmed' | 'Declined' | 'Swapped' | 'Open'; notes: string | null }>,
        ) =>
          client.patch<ApiResponse<RotaAssignment>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-instances/${encodeURIComponent(instanceId)}/assignments/${encodeURIComponent(assignmentId)}`,
            data,
          ),

        // Swap requests
        createSwapRequest: (
          branchDeptId: string,
          instanceId: string,
          assignmentId: string,
          data: { proposedMemberId?: string | null; reason?: string | null },
        ) =>
          client.post<ApiResponse<RotaSwapRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-instances/${encodeURIComponent(instanceId)}/assignments/${encodeURIComponent(assignmentId)}/swap-requests`,
            data,
          ),
        listSwapRequests: (
          branchDeptId: string,
          params?: {
            status?: 'pending' | 'approved' | 'rejected' | 'cancelled';
          } & PageParams,
        ) => {
          const qs = new URLSearchParams();
          if (params?.status) qs.set('status', params.status);
          setPaging(qs, params);
          const query = qs.toString();
          return client.get<ApiResponse<PaginatedResponse<RotaSwapRequestWithDetails>>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-swap-requests${query ? `?${query}` : ''}`,
          );
        },
        reviewSwapRequest: (
          branchDeptId: string,
          requestId: string,
          data: { decision: 'approved' | 'rejected'; reviewNotes?: string | null },
        ) =>
          client.patch<ApiResponse<RotaSwapRequest>>(
            `/api/departments/${encodeURIComponent(branchDeptId)}/rota-swap-requests/${encodeURIComponent(requestId)}`,
            data,
          ),
      },
    },

    /**
     * Cross-cutting follow-ups. Fellowship- and department-context writes live
     * on their own module routes, where the route itself declares the context;
     * these are the branch context and the queues of people who need a
     * follow-up but belong to no group.
     */
    followups: {
      createBranchFollowup: (data: CreateBranchFollowupRequest) =>
        client.post<ApiResponse<FellowshipFollowup>>('/api/followups', data),
      /**
       * Correct a branch follow-up. There is no delete counterpart here and
       * there will not be one; this is the whole correction path.
       */
      updateBranchFollowup: (followupId: string, data: UpdateBranchFollowupRequest) =>
        client.patch<ApiResponse<FellowshipFollowup>>(
          `/api/followups/${encodeURIComponent(followupId)}`,
          data,
        ),
      firstTimerQueue: (params?: { branchId?: string; limit?: number }) => {
        const query = new URLSearchParams(
          Object.entries(params ?? {}).filter(([, v]) => v !== undefined) as [string, string][],
        ).toString();
        return client.get<ApiResponse<FollowupQueueRow[]>>(
          `/api/followups/queues/first-timers${query ? `?${query}` : ''}`,
        );
      },
      noGroupQueue: (params?: { branchId?: string; limit?: number }) => {
        const query = new URLSearchParams(
          Object.entries(params ?? {}).filter(([, v]) => v !== undefined) as [string, string][],
        ).toString();
        return client.get<ApiResponse<FollowupQueueRow[]>>(
          `/api/followups/queues/no-group${query ? `?${query}` : ''}`,
        );
      },
      due: (params?: { branchId?: string; limit?: number }) => {
        const query = new URLSearchParams(
          Object.entries(params ?? {}).filter(([, v]) => v !== undefined) as [string, string][],
        ).toString();
        return client.get<ApiResponse<DueFollowupRow[]>>(
          `/api/followups/due${query ? `?${query}` : ''}`,
        );
      },

      /**
       * Who follows up whom.
       *
       * The assigner's queue, and the two writes that grant and withdraw the
       * right to follow somebody up. Shared by all three contexts: the context
       * travels in the request rather than in the path, because an assignment
       * made in one relationship must not grant reach in another.
       */
      assignments: {
        /**
         * Everybody the context is responsible for, each with who holds them.
         * The rows nobody holds carry `isUnassigned` — that is what the screen
         * is for.
         */
        queue: (params: FollowupAssignmentQueueParams) => {
          const query = new URLSearchParams(
            Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][],
          ).toString();
          return client.get<ApiResponse<FollowupAssignmentQueueRow[]>>(
            `/api/followups/assignments?${query}`,
          );
        },
        /**
         * Who may be given work here. Not derivable from `queue`: on the branch
         * queue the rows are people in no group and the candidates are the
         * branch's Follow-Up Team.
         */
        candidates: (params: FollowupAssignmentQueueParams) => {
          const query = new URLSearchParams(
            Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][],
          ).toString();
          return client.get<ApiResponse<FollowupAssignmentCandidate[]>>(
            `/api/followups/assignments/candidates?${query}`,
          );
        },
        assign: (data: AssignFollowupRequest) =>
          client.post<ApiResponse<FollowupAssignment>>('/api/followups/assignments', data),
        /**
         * End an assignment. `end`, not `remove`: nothing is destroyed, the row
         * stays with its `endedReason` so a handoff can be told from a
         * deliberate unassignment afterwards.
         */
        end: (assignmentId: string) =>
          client.post<ApiResponse<FollowupAssignment>>(
            `/api/followups/assignments/${encodeURIComponent(assignmentId)}/end`,
            {},
          ),
      },
    },

    me: {
      rota: (params?: { from?: string; to?: string }) => {
        const qs = new URLSearchParams();
        if (params?.from) qs.set('from', params.from);
        if (params?.to) qs.set('to', params.to);
        const query = qs.toString();
        return client.get<ApiResponse<Array<{
          assignmentId: string;
          instanceId: string;
          branchDepartmentId: string;
          templateId: string;
          templateName: string;
          serviceDate: string;
          startTime: string | null;
          slotRoleName: string;
          status: string;
          instanceStatus: string;
        }>>>(`/api/me/rota${query ? `?${query}` : ''}`);
      },
      /** The control-centre payload — one request per home-screen render. */
      home: () => client.get<ApiResponse<MeHomeResponse>>('/api/me/home'),
      leadership: () =>
        client.get<ApiResponse<MeLeadershipResponse>>('/api/me/leadership'),
      approvals: () =>
        client.get<ApiResponse<MeApprovalItem[]>>('/api/me/approvals'),

      /**
       * The caller's own children. Creating one is allowed (the parent is the
       * source of the data); linking to an existing child is not, and stays
       * with admins who can verify the claim.
       */
      children: {
        list: () => client.get<ApiResponse<MyChild[]>>('/api/me/children'),
        add: (data: AddMyChildRequest) =>
          client.post<ApiResponse<MyChild>>('/api/me/children', data),
      },
      followups: () =>
        client.get<ApiResponse<MeFollowupItem[]>>('/api/me/followups'),
      welfareInbox: () =>
        client.get<ApiResponse<ConcernInboxItem[]>>('/api/me/followups/welfare'),
      safeguardingInbox: () =>
        client.get<ApiResponse<ConcernInboxItem[]>>(
          '/api/me/followups/safeguarding',
        ),
      activity: () =>
        client.get<ApiResponse<MeActivityItem[]>>('/api/me/activity'),
      notificationPreferences: {
        list: () =>
          client.get<ApiResponse<ListNotificationPreferencesResponse>>(
            '/api/me/notification-preferences',
          ),
        update: (data: UpdateNotificationPreferenceRequest) =>
          client.put<ApiResponse<NotificationPreferencePayload>>(
            '/api/me/notification-preferences',
            data,
          ),
      },
      auditLog: () =>
        client.get<ApiResponse<ListMyAuditLogResponse>>('/api/me/audit-log'),
      consent: {
        list: () =>
          client.get<ApiResponse<ListMyConsentResponse>>('/api/me/consent'),
        record: (data: RecordConsentRequest) =>
          client.post<ApiResponse<ConsentStatus>>('/api/me/consent', data),
      },
      exportData: () =>
        client.get<ApiResponse<MyDataExport>>('/api/me/export'),
      deleteAccount: (data: DeleteAccountRequest) =>
        client.post<ApiResponse<{ deleted: true }>>('/api/me/delete-account', data),
    },

    analytics: {
      adminStats: () =>
        client.get<ApiResponse<AdminDashboardStats>>('/api/analytics/admin'),
      branchStats: () =>
        client.get<ApiResponse<BranchDashboardStats>>('/api/analytics/branch'),
      fellowshipStats: () =>
        client.get<ApiResponse<FellowshipDashboardStats>>('/api/analytics/fellowship'),
      memberStats: () =>
        client.get<ApiResponse<MemberDashboardStats>>('/api/analytics/member'),
    },

    reports: {
      memberGrowth: () =>
        client.get<ApiResponse<ReportsMemberGrowth[]>>('/api/reports/member-growth'),
      attendanceTrend: () =>
        client.get<ApiResponse<ReportsAttendanceTrend[]>>('/api/reports/attendance-trend'),
      fellowshipActivity: () =>
        client.get<ApiResponse<ReportsFellowshipActivity[]>>('/api/reports/fellowship-activity'),
    },

    outreach: {
      programs: {
        list: (params?: {
          page?: number;
          limit?: number;
          search?: string;
          branchId?: string;
          isCompleted?: boolean;
          coordinatorId?: string;
          startDate?: string;
          endDate?: string;
        }) => {
          const qs = new URLSearchParams();
          if (params?.page) qs.set('page', String(params.page));
          if (params?.limit) qs.set('limit', String(params.limit));
          if (params?.search) qs.set('search', params.search);
          if (params?.branchId) qs.set('branchId', params.branchId);
          if (params?.isCompleted !== undefined) qs.set('isCompleted', String(params.isCompleted));
          if (params?.coordinatorId) qs.set('coordinatorId', params.coordinatorId);
          if (params?.startDate) qs.set('startDate', params.startDate);
          if (params?.endDate) qs.set('endDate', params.endDate);
          const query = qs.toString();
          // `summary` counts active and completed across everything the
          // caller can see, so the two tabs can show real figures rather than
          // counting the twenty rows this page happens to hold.
          return client.get<
            ApiResponse<PaginatedResponse<any> & { summary: { active: number; completed: number } }>
          >(`/api/outreach/programs${query ? `?${query}` : ''}`);
        },
        get: (id: string) =>
          client.get<ApiResponse<any>>(`/api/outreach/programs/${encodeURIComponent(id)}`),
        create: (data: any) =>
          client.post<ApiResponse<any>>('/api/outreach/programs', data),
        update: (id: string, data: any) =>
          client.put<ApiResponse<any>>(`/api/outreach/programs/${encodeURIComponent(id)}`, data),
        registerWorker: (programId: string, data: { memberId: string; role?: string; notes?: string }) =>
          client.post<ApiResponse<any>>(`/api/outreach/programs/${encodeURIComponent(programId)}/participants`, data),
      },
    },

    souls: {
      list: (params?: {
        page?: number;
        limit?: number;
        search?: string;
        status?: string;
        assignedMemberId?: string;
        outreachId?: string;
        overdueOnly?: boolean;
      }) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.search) qs.set('search', params.search);
        if (params?.status) qs.set('status', params.status);
        if (params?.assignedMemberId) qs.set('assignedMemberId', params.assignedMemberId);
        if (params?.outreachId) qs.set('outreachId', params.outreachId);
        if (params?.overdueOnly !== undefined) qs.set('overdueOnly', String(params.overdueOnly));
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<any>>>(`/api/souls${query ? `?${query}` : ''}`);
      },
      get: (id: string) =>
        client.get<ApiResponse<any>>(`/api/souls/${encodeURIComponent(id)}`),
      capture: (data: any) =>
        client.post<ApiResponse<any>>('/api/souls', data),
      updateStatus: (id: string, data: { status: string; convertedToMemberId?: string }) =>
        client.put<ApiResponse<any>>(`/api/souls/${encodeURIComponent(id)}/status`, data),
      reassign: (id: string, data: { assignedMemberId: string }) =>
        client.put<ApiResponse<any>>(`/api/souls/${encodeURIComponent(id)}/assign`, data),
      bulkReassign: (data: { soulIds: string[]; assignedMemberId: string }) =>
        client.post<ApiResponse<{ reassignedCount: number; soulIds: string[] }>>('/api/souls/bulk-assign', data),
      logFollowUp: (id: string, data: any) =>
        client.post<ApiResponse<any>>(`/api/souls/${encodeURIComponent(id)}/follow-ups`, data),
      getFollowUps: (id: string, params?: { page?: number; limit?: number }) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        const query = qs.toString();
        return client.get<ApiResponse<any>>(`/api/souls/${encodeURIComponent(id)}/follow-ups${query ? `?${query}` : ''}`);
      },
      convert: (id: string) =>
        client.post<ApiResponse<any>>(`/api/souls/${encodeURIComponent(id)}/convert`, {}),
      exportCsv: () =>
        client.getBlob('/api/souls/export'),
    },

    dashboard: {
      overview: (params?: { dateFrom?: string; dateTo?: string; programId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
        if (params?.dateTo) qs.set('dateTo', params.dateTo);
        if (params?.programId) qs.set('programId', params.programId);
        const query = qs.toString();
        return client.get<ApiResponse<any>>(`/api/outreach/dashboard/overview${query ? `?${query}` : ''}`);
      },
      analytics: (params?: { dateFrom?: string; dateTo?: string; programId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
        if (params?.dateTo) qs.set('dateTo', params.dateTo);
        if (params?.programId) qs.set('programId', params.programId);
        const query = qs.toString();
        return client.get<ApiResponse<any>>(`/api/outreach/dashboard/analytics${query ? `?${query}` : ''}`);
      },
      souls: (params?: {
        ragStatus?: 'RED' | 'AMBER' | 'GREEN';
        status?: string;
        page?: number;
        limit?: number;
        dateFrom?: string;
        dateTo?: string;
        programId?: string;
      }) => {
        const qs = new URLSearchParams();
        if (params?.ragStatus) qs.set('ragStatus', params.ragStatus);
        if (params?.status) qs.set('status', params.status);
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
        if (params?.dateTo) qs.set('dateTo', params.dateTo);
        if (params?.programId) qs.set('programId', params.programId);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<any>>>(`/api/outreach/dashboard/souls${query ? `?${query}` : ''}`);
      },
      followUpsOverview: (params?: { dateFrom?: string; dateTo?: string; programId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
        if (params?.dateTo) qs.set('dateTo', params.dateTo);
        if (params?.programId) qs.set('programId', params.programId);
        const query = qs.toString();
        return client.get<ApiResponse<any>>(`/api/outreach/dashboard/follow-ups/overview${query ? `?${query}` : ''}`);
      },
      followUps: (params?: {
        ragStatus?: 'RED' | 'AMBER' | 'GREEN';
        page?: number;
        limit?: number;
        dateFrom?: string;
        dateTo?: string;
        programId?: string;
      }) => {
        const qs = new URLSearchParams();
        if (params?.ragStatus) qs.set('ragStatus', params.ragStatus);
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
        if (params?.dateTo) qs.set('dateTo', params.dateTo);
        if (params?.programId) qs.set('programId', params.programId);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<any>>>(`/api/outreach/dashboard/follow-ups${query ? `?${query}` : ''}`);
      },
    },
    newBelievers: {
      health: (params?: { branchId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        const q = qs.toString();
        return client.get<ApiResponse<NewBelieverHealthSummary>>(`/api/new-believers/health${q ? `?${q}` : ''}`);
      },
      me: () => client.get<ApiResponse<NewBelieverHats>>('/api/new-believers/me'),
      enrollments: {
        list: (params?: EnrollmentListParams) => {
          const qs = new URLSearchParams();
          if (params?.branchId) qs.set('branchId', params.branchId);
          if (params?.stage) qs.set('stage', params.stage);
          if (params?.teacherId) qs.set('teacherId', params.teacherId);
          if (params?.stale) qs.set('stale', 'true');
          if (params?.sortBy) qs.set('sortBy', params.sortBy);
          if (params?.page) qs.set('page', String(params.page));
          if (params?.limit) qs.set('limit', String(params.limit));
          if (params?.mentorId) qs.set('mentorId', params.mentorId);
          const q = qs.toString();
          return client.get<ApiResponse<NewBelieverEnrollmentListResponse>>(
            `/api/new-believers/enrollments${q ? `?${q}` : ''}`,
          );
        },
        bulkAdvance: (data: BulkAdvanceEnrollmentsRequest) =>
          client.post<ApiResponse<BulkAdvanceEnrollmentsResult>>('/api/new-believers/enrollments/bulk-advance', data),
        alerts: () =>
          client.get<ApiResponse<{ data: NewBelieverEnrollmentWithMember[]; total: number; page: number; limit: number }>>('/api/new-believers/enrollments/alerts'),
        get: (id: string) =>
          client.get<ApiResponse<NewBelieverEnrollmentDetail>>(`/api/new-believers/enrollments/${id}`),
        create: (data: CreateEnrollmentRequest) =>
          client.post<ApiResponse<NewBelieverEnrollment>>('/api/new-believers/enrollments', data),
        update: (id: string, data: UpdateEnrollmentRequest) =>
          client.patch<ApiResponse<NewBelieverEnrollment>>(`/api/new-believers/enrollments/${id}`, data),
        remove: (id: string, data: RemoveEnrollmentRequest) =>
          client.post<ApiResponse<NewBelieverEnrollment>>(`/api/new-believers/enrollments/${id}/remove`, data),
        listMentorFollowups: (enrollmentId: string) =>
          client.get<ApiResponse<MentorFollowupItem[]>>(`/api/new-believers/enrollments/${enrollmentId}/mentor-followups`),
        createMentorFollowup: (enrollmentId: string, data: CreateMentorFollowupRequest) =>
          client.post<ApiResponse<MentorFollowupItem>>(`/api/new-believers/enrollments/${enrollmentId}/mentor-followups`, data),
        // No delete. No follow-up in this system is deletable, in any table
        // (12/12/2026); this is the correction path that replaces it.
        updateMentorFollowup: (
          followupId: string,
          data: { note?: string; contactedAt?: string },
        ) =>
          client.patch<ApiResponse<MentorFollowupItem>>(
            `/api/new-believers/mentor-followups/${encodeURIComponent(followupId)}`,
            data,
          ),
      },
      sessions: {
        list: (params?: SessionListParams) => {
          const qs = new URLSearchParams();
          if (params?.branchId) qs.set('branchId', params.branchId);
          if (params?.upcoming) qs.set('upcoming', 'true');
          setPaging(qs, params);
          const q = qs.toString();
          return client.get<ApiResponse<PaginatedResponse<NewBelieverSession>>>(
            `/api/new-believers/sessions${q ? `?${q}` : ''}`,
          );
        },
        get: (id: string) =>
          client.get<ApiResponse<NewBelieverSession>>(
            `/api/new-believers/sessions/${encodeURIComponent(id)}`,
          ),
        create: (data: CreateNewBelieverSessionRequest) =>
          client.post<ApiResponse<NewBelieverSession>>('/api/new-believers/sessions', data),
        update: (id: string, data: UpdateNewBelieverSessionRequest) =>
          client.patch<ApiResponse<NewBelieverSession>>(`/api/new-believers/sessions/${id}`, data),
        getAttendance: (sessionId: string) =>
          client.get<ApiResponse<NewBelieverAttendanceWithMember[]>>(`/api/new-believers/sessions/${sessionId}/attendance`),
        recordAttendance: (sessionId: string, data: RecordNewBelieverAttendanceRequest) =>
          client.post<ApiResponse<{ recorded: number }>>(`/api/new-believers/sessions/${sessionId}/attendance`, data),
      },
    },

    // Membership classes. Cohorts are church-wide, so nothing here takes a
    // branchId — see packages/database/src/schema/membership.ts.
    membership: {
      /**
       * The caller's own membership. Always allowed, never gated.
       *
       * `interest` is their most recent pool entry of ANY status, so the
       * screen can say "your place lapsed" rather than silently offering the
       * sign-up button again as though nothing had happened.
       *
       * An enrolment is reported the same way and for the same reason, but
       * across TWO fields rather than one. `enrollment` is the live one and
       * is null unless the caller is actually in the cohort; an ended one
       * arrives as `endedEnrollment`, carrying no readiness. One nullable
       * field holding any status is what produced the bug where a withdrawn
       * member kept seeing "In progress": `if (mine.enrollment)` is what
       * every client writes, so that field has to mean what it looks like.
       */
      me: () =>
        client.get<
          ApiResponse<{
            enrollment: MembershipEnrollmentDetail | null;
            endedEnrollment: MembershipEndedEnrollment | null;
            readiness: MembershipGraduationReadiness | null;
            interest: MembershipInterest | null;
            /**
             * Whether the caller is a confirmed Member. Branch on THIS, not on
             * `confirmedAt`, which is null both for someone who is not a
             * Member and for a Member whose completion date the branch never
             * recorded (the onboarding backfill writes exactly that case).
             */
            confirmed: boolean;
            confirmedAt: string | null;
          }>
        >('/api/membership/me'),

      /**
       * Champion's / admin's read-only view of their branch's waitlist +
       * admitted members. Multi-branch Champions see the union.
       */
      branchView: (params?: MembershipBranchViewParams) => {
        const qs = new URLSearchParams();
        // The two lists page independently, so each gets its own param.
        if (params?.waitlistPage !== undefined) {
          qs.set('waitlistPage', String(params.waitlistPage));
        }
        if (params?.enrolledPage !== undefined) {
          qs.set('enrolledPage', String(params.enrolledPage));
        }
        if (params?.limit !== undefined) qs.set('limit', String(params.limit));
        const query = qs.toString();
        return client.get<ApiResponse<MembershipBranchViewResponse>>(
          `/api/membership/branch-view${query ? `?${query}` : ''}`,
        );
      },

      /**
       * The interest pool. Enrolment is not self-service: a member expresses
       * interest here and an admin later admits them into a cohort.
       */
      interest: {
        /** Join the pool. The caller's own action; needs no capability. */
        express: (data: {
          preferredClassDay?: MembershipClassDay;
          startedAttendingOn?: string;
          attendsAnotherChurch?: boolean;
        } = {}) =>
          client.post<ApiResponse<MembershipInterest>>('/api/membership/interest', data),
        /** Leave the pool. Terminal — re-joining later starts a fresh wait. */
        withdraw: () =>
          client.delete<ApiResponse<MembershipInterest>>('/api/membership/interest'),
        /** The admin's view of who is waiting. Defaults to status=waiting. */
        list: (params?: ListMembershipInterestQuery) => {
          const qs = new URLSearchParams();
          if (params?.status) qs.set('status', params.status);
          if (params?.branchId) qs.set('branchId', params.branchId);
          if (params?.search) qs.set('search', params.search);
          if (params?.page) qs.set('page', String(params.page));
          if (params?.limit) qs.set('limit', String(params.limit));
          const q = qs.toString();
          return client.get<
            ApiResponse<{
              interest: MembershipInterestWithMember[];
              pagination: { page: number; limit: number; total: number; totalPages: number };
            }>
          >(`/api/membership/interest${q ? `?${q}` : ''}`);
        },
      },

      cohorts: {
        list: (params?: {
          status?: MembershipCohortStatus;
          enrolmentOpen?: boolean;
          includeInactive?: boolean;
          page?: number;
          limit?: number;
        }) => {
          const qs = new URLSearchParams();
          if (params?.status) qs.set('status', params.status);
          if (params?.enrolmentOpen !== undefined)
            qs.set('enrolmentOpen', String(params.enrolmentOpen));
          if (params?.includeInactive) qs.set('includeInactive', 'true');
          if (params?.page) qs.set('page', String(params.page));
          if (params?.limit) qs.set('limit', String(params.limit));
          const q = qs.toString();
          return client.get<
            ApiResponse<{
              cohorts: MembershipCohortSummary[];
              pagination: { page: number; limit: number; total: number; totalPages: number };
            }>
          >(`/api/membership/cohorts${q ? `?${q}` : ''}`);
        },
        // Teachers come back on the sessions, not the cohort: each session
        // names whoever taught it, and that varies within one cohort.
        get: (id: string) =>
          client.get<ApiResponse<MembershipCohort & { sessions: MembershipSession[] }>>(
            `/api/membership/cohorts/${id}`,
          ),
        create: (data: CreateMembershipCohortRequest) =>
          client.post<ApiResponse<MembershipCohort>>('/api/membership/cohorts', data),
        update: (id: string, data: UpdateMembershipCohortRequest) =>
          client.patch<ApiResponse<MembershipCohort>>(`/api/membership/cohorts/${id}`, data),
        archive: (id: string) =>
          client.delete<ApiResponse<MembershipCohort>>(`/api/membership/cohorts/${id}`),

        /**
         * Upsert by session number: one session 3 per cohort, always.
         * `teacherId` names whoever is teaching that single session and
         * confers no permissions.
         */
        saveSession: (id: string, data: UpsertMembershipSessionRequest) =>
          client.put<ApiResponse<MembershipSession>>(
            `/api/membership/cohorts/${id}/sessions`,
            data,
          ),

        /**
         * Admit people into this cohort. The only way in. Named members who
         * hold a waiting pool entry have it closed in the same call.
         */
        admit: (id: string, data: AdmitMembersRequest) =>
          client.post<ApiResponse<MembershipEnrollment[]>>(
            `/api/membership/cohorts/${id}/admit`,
            data,
          ),
        // NOT paged, deliberately. The roster feeds the session-marking and
        // graduation tabs, which are whole-cohort operations: a page would
        // mark and graduate only the rows that happened to be loaded. It is
        // also bounded by cohort size rather than by time, so it does not
        // grow the way the per-week lists do. Bounding it needs the marking
        // and graduation work moved server-side first.
        enrollments: (
          id: string,
          params?: { status?: MembershipEnrollmentStatus; branchId?: string; search?: string },
        ) => {
          const qs = new URLSearchParams();
          if (params?.status) qs.set('status', params.status);
          if (params?.branchId) qs.set('branchId', params.branchId);
          if (params?.search) qs.set('search', params.search);
          const q = qs.toString();
          return client.get<ApiResponse<MembershipEnrollmentWithMember[]>>(
            `/api/membership/cohorts/${id}/enrollments${q ? `?${q}` : ''}`,
          );
        },

        recordInduction: (id: string, data: RecordInductionRequest) =>
          client.post<ApiResponse<{ updated: number; enrollments: MembershipEnrollment[] }>>(
            `/api/membership/cohorts/${id}/induction`,
            data,
          ),
        graduate: (id: string, data: GraduateMembersRequest) =>
          client.post<
            ApiResponse<{
              graduated: number;
              graduatedIds: string[];
              blocked: { enrollmentId: string; outstanding: string[] }[];
            }>
          >(`/api/membership/cohorts/${id}/graduate`, data),
      },

      sessions: {
        /** One write for the whole register: attendance plus homework and quiz. */
        saveRecords: (sessionId: string, data: SaveMembershipSessionRecordsRequest) =>
          client.put<ApiResponse<{ saved: number }>>(
            `/api/membership/sessions/${sessionId}/records`,
            data,
          ),
      },

      recordFinalTest: (data: RecordFinalTestRequest) =>
        client.post<ApiResponse<MembershipEnrollment>>('/api/membership/final-test', data),

      enrollments: {
        get: (enrollmentId: string) =>
          client.get<ApiResponse<MembershipEnrollmentDetail>>(
            `/api/membership/enrollments/${enrollmentId}`,
          ),
        withdraw: (enrollmentId: string, data: WithdrawMembershipEnrollmentRequest) =>
          client.post<ApiResponse<MembershipEnrollment>>(
            `/api/membership/enrollments/${enrollmentId}/withdraw`,
            data,
          ),
      },
    },

    forms: {
      // Caller capabilities — drives /forms landing + filter gating.
      myCapabilities: () =>
        client.get<ApiResponse<FormsCapabilities>>('/api/forms/me/capabilities'),

      // Caller's own submissions — personal paper trail across branches.
      mySubmissions: (params?: PageParams) => {
        const qs = new URLSearchParams();
        setPaging(qs, params);
        const q = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<FormSubmission>>>(
          `/api/forms/me/submissions${q ? `?${q}` : ''}`,
        );
      },

      // Submit a form (any logged-in member). Branch is forced server-side.
      submit: (formType: FormType, data: SubmitFormRequest) =>
        client.post<ApiResponse<FormSubmission>>(`/api/forms/${encodeURIComponent(formType)}/submit`, data),

      // Typeahead for the altar-call search-and-select.
      memberSearch: (params: FormMemberSearchParams) => {
        const qs = new URLSearchParams();
        qs.set('q', params.q);
        if (params.branchId) qs.set('branchId', params.branchId);
        return client.get<ApiResponse<FormMemberSearchResult[]>>(`/api/forms/member-search?${qs.toString()}`);
      },

      submissions: {
        list: (params?: ListFormSubmissionsParams) => {
          const qs = new URLSearchParams();
          if (params?.branchId) qs.set('branchId', params.branchId);
          if (params?.formType) qs.set('formType', params.formType);
          if (params?.status) qs.set('status', params.status);
          if (params?.from) qs.set('from', params.from);
          if (params?.to) qs.set('to', params.to);
          setPaging(qs, params);
          const q = qs.toString();
          return client.get<ApiResponse<PaginatedResponse<FormSubmission>>>(
            `/api/forms/submissions${q ? `?${q}` : ''}`,
          );
        },
        get: (id: string) =>
          client.get<ApiResponse<FormSubmission>>(`/api/forms/submissions/${encodeURIComponent(id)}`),
        update: (id: string, data: UpdateFormSubmissionRequest) =>
          client.patch<ApiResponse<FormSubmission>>(`/api/forms/submissions/${encodeURIComponent(id)}`, data),
        exportCsv: (params: ExportFormSubmissionsParams) => {
          const qs = new URLSearchParams();
          qs.set('formType', params.formType);
          if (params.branchId) qs.set('branchId', params.branchId);
          if (params.status) qs.set('status', params.status);
          if (params.from) qs.set('from', params.from);
          if (params.to) qs.set('to', params.to);
          return client.getBlob(`/api/forms/submissions/export?${qs.toString()}`);
        },
      },

      attendees: {
        dormant: (params?: ListDormantAttendeesParams) => {
          const qs = new URLSearchParams();
          if (params?.branchId) qs.set('branchId', params.branchId);
          // `!== undefined`, not truthiness: `page: 0` is invalid and should
          // be rejected by the server rather than silently dropped here into
          // a default of page 1.
          if (params?.page !== undefined) qs.set('page', String(params.page));
          if (params?.limit !== undefined) qs.set('limit', String(params.limit));
          const q = qs.toString();
          return client.get<ApiResponse<PaginatedResponse<DormantAttendee>>>(`/api/forms/attendees/dormant${q ? `?${q}` : ''}`);
        },
        archive: (data: ArchiveAttendeesRequest) =>
          client.post<ApiResponse<ArchiveAttendeesResult>>('/api/forms/attendees/archive', data),
      },

      visitors: {
        dormant: (params?: ListDormantVisitorsParams) => {
          const qs = new URLSearchParams();
          if (params?.branchId) qs.set('branchId', params.branchId);
          // `!== undefined`, not truthiness: `page: 0` is invalid and should
          // be rejected by the server rather than silently dropped here into
          // a default of page 1.
          if (params?.page !== undefined) qs.set('page', String(params.page));
          if (params?.limit !== undefined) qs.set('limit', String(params.limit));
          const q = qs.toString();
          return client.get<ApiResponse<PaginatedResponse<DormantVisitor>>>(`/api/forms/visitors/dormant${q ? `?${q}` : ''}`);
        },
        // Archive payload + result shapes mirror attendees one-to-one.
        archive: (data: ArchiveAttendeesRequest) =>
          client.post<ApiResponse<ArchiveAttendeesResult>>('/api/forms/visitors/archive', data),
      },
    },

    attendance: {
      listServices: (params?: ServiceListParams) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.type) qs.set('type', params.type);
        if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
        if (params?.dateTo) qs.set('dateTo', params.dateTo);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<ServiceSummary>>>(`/api/attendance/services${query ? `?${query}` : ''}`);
      },
      getService: (id: string) =>
        client.get<ApiResponse<ServiceWithDetail>>(`/api/attendance/services/${encodeURIComponent(id)}`),
      createService: (data: CreateServiceRequest) =>
        client.post<ApiResponse<ServiceSummary>>('/api/attendance/services', data),
      updateService: (id: string, data: UpdateServiceRequest) =>
        client.patch<ApiResponse<ServiceSummary>>(`/api/attendance/services/${encodeURIComponent(id)}`, data),
      deleteService: (id: string) =>
        client.delete<ApiResponse<ServiceSummary>>(`/api/attendance/services/${encodeURIComponent(id)}`),

      roster: (serviceId: string, params?: RosterParams) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.search) qs.set('search', params.search);
        const query = qs.toString();
        return client.get<ApiResponse<RosterResponse>>(`/api/attendance/services/${encodeURIComponent(serviceId)}/roster${query ? `?${query}` : ''}`);
      },
      recordAttendance: (serviceId: string, data: RecordServiceAttendanceRequest) =>
        client.post<ApiResponse<RecordAttendanceResult>>(`/api/attendance/services/${encodeURIComponent(serviceId)}/records`, data),
      // Paged, with a server-computed status tally. `summary` describes the
      // whole service whichever page is on screen, so a register never has
      // to add up the rows it happens to hold.
      listAttendance: (
        serviceId: string,
        params?: PageParams & { status?: ServiceAttendanceStatus },
      ) => {
        const qs = new URLSearchParams();
        setPaging(qs, params);
        if (params?.status) qs.set('status', params.status);
        const query = qs.toString();
        return client.get<ApiResponse<ServiceAttendanceResponse>>(
          `/api/attendance/services/${encodeURIComponent(serviceId)}/records${query ? `?${query}` : ''}`,
        );
      },
      // There is no unverified `selfCheckIn` any more. Attendance is recorded
      // only where somebody was seen: the member scans the rotating desk code
      // (`selfCheckInQr`), or an usher scans the member's code and records it.
      selfCheckInCandidates: () =>
        client.get<ApiResponse<SelfCheckInCandidate[]>>('/api/attendance/self-check-in/candidates'),
      // Rotating QR pair: admin polls `getQrToken`; member scan posts to `selfCheckInQr`.
      // Verifier accepts the current or previous 30s bucket so a scan on the
      // second before rotation still succeeds.
      getQrToken: (serviceId: string) =>
        client.get<ApiResponse<QrTokenPayload>>(
          `/api/attendance/services/${encodeURIComponent(serviceId)}/qr-token`,
        ),
      selfCheckInQr: (params: { serviceId: string } & SelfCheckInQrRequest) =>
        client.post<ApiResponse<SelfCheckInResult>>(
          `/api/attendance/services/${encodeURIComponent(params.serviceId)}/self-check-in-qr`,
          { token: params.token },
        ),

      trends: (params?: AttendanceTrendsParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        if (params?.departmentId) qs.set('departmentId', params.departmentId);
        if (params?.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        const query = qs.toString();
        return client.get<ApiResponse<AttendanceTrendPoint[]>>(`/api/attendance/reports/trends${query ? `?${query}` : ''}`);
      },
      missingMembers: (params?: MissingMembersParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.services) qs.set('services', String(params.services));
        if (params?.departmentId) qs.set('departmentId', params.departmentId);
        if (params?.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        const query = qs.toString();
        return client.get<ApiResponse<MissingMember[]>>(`/api/attendance/reports/missing-members${query ? `?${query}` : ''}`);
      },
      byBranch: (params?: BranchAttendanceParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        if (params?.engagedWindowMonths) qs.set('engagedWindowMonths', String(params.engagedWindowMonths));
        const query = qs.toString();
        return client.get<ApiResponse<BranchAttendanceRate[]>>(`/api/attendance/reports/by-branch${query ? `?${query}` : ''}`);
      },
      heatmap: (params: AttendanceHeatmapParams) => {
        const qs = new URLSearchParams();
        qs.set('branchId', params.branchId);
        if (params.weeks) qs.set('weeks', String(params.weeks));
        if (params.departmentId) qs.set('departmentId', params.departmentId);
        if (params.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        if (params.engagedWindowMonths) qs.set('engagedWindowMonths', String(params.engagedWindowMonths));
        if (params.engagedOnly !== undefined) qs.set('engagedOnly', String(params.engagedOnly));
        return client.get<ApiResponse<AttendanceHeatmap>>(`/api/attendance/reports/heatmap?${qs.toString()}`);
      },
      frequencyBuckets: (params?: FrequencyBucketParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.engagedWindowMonths) qs.set('engagedWindowMonths', String(params.engagedWindowMonths));
        if (params?.departmentId) qs.set('departmentId', params.departmentId);
        if (params?.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        const query = qs.toString();
        return client.get<ApiResponse<FrequencyBucketReport>>(`/api/attendance/reports/frequency-buckets${query ? `?${query}` : ''}`);
      },
      firstTimeReturning: (params?: FirstTimeReturningParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        if (params?.departmentId) qs.set('departmentId', params.departmentId);
        if (params?.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        const query = qs.toString();
        return client.get<ApiResponse<FirstTimeReturningPoint[]>>(`/api/attendance/reports/first-time-returning${query ? `?${query}` : ''}`);
      },
      summary: (params?: AttendanceSummaryParams) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        if (params?.departmentId) qs.set('departmentId', params.departmentId);
        if (params?.fellowshipId) qs.set('fellowshipId', params.fellowshipId);
        const query = qs.toString();
        return client.get<ApiResponse<AttendanceSummary>>(`/api/attendance/reports/summary${query ? `?${query}` : ''}`);
      },
      canRecord: (params?: { branchId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.branchId) qs.set('branchId', params.branchId);
        const query = qs.toString();
        return client.get<ApiResponse<{ canRecord: boolean }>>(`/api/attendance/me/can-record${query ? `?${query}` : ''}`);
      },
      cohortDiff: (body: CohortDiffRequest) =>
        client.post<ApiResponse<CohortDiffResult>>('/api/attendance/reports/cohort-diff', body),
      mine: (params?: { weeks?: number }) => {
        const qs = new URLSearchParams();
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        const query = qs.toString();
        return client.get<ApiResponse<MyAttendanceSnapshot>>(`/api/attendance/me${query ? `?${query}` : ''}`);
      },
      departmentReport: (branchDeptId: string, params?: { weeks?: number }) => {
        const qs = new URLSearchParams();
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        const query = qs.toString();
        return client.get<ApiResponse<DepartmentAttendanceReport>>(
          `/api/attendance/reports/department/${encodeURIComponent(branchDeptId)}${query ? `?${query}` : ''}`,
        );
      },
      fellowshipReport: (fellowshipId: string, params?: { weeks?: number }) => {
        const qs = new URLSearchParams();
        if (params?.weeks) qs.set('weeks', String(params.weeks));
        const query = qs.toString();
        return client.get<ApiResponse<FellowshipAttendanceReport>>(
          `/api/attendance/reports/fellowship/${encodeURIComponent(fellowshipId)}${query ? `?${query}` : ''}`,
        );
      },
    },
    media: {
      mintUploadUrl: (data: MintUploadUrlRequest) =>
        client.post<ApiResponse<MintUploadUrlResponse>>('/api/media/upload-url', data),
    },

    // Gift Aid. Declarations name the CHARITY, so nothing here is
    // branch-scoped — `branchId` is only ever a filter on the admin queue.
    giftAid: {
      /**
       * The caller's own position: the declaration in force, the history
       * beneath it, and whether the profile should offer "declare" or
       * "update". Gated on nothing but being signed in.
       */
      me: () => client.get<ApiResponse<MyGiftAidStatus>>('/api/gift-aid/me'),

      declare: (data: GiftAidDeclarationRequest) =>
        client.post<ApiResponse<GiftAidDeclaration>>('/api/gift-aid/me', data),

      /** Prospective. Earlier claims stand; nothing is deleted. */
      withdraw: (data?: { notes?: string }) =>
        client.post<ApiResponse<GiftAidDeclaration>>('/api/gift-aid/me/withdraw', data ?? {}),

      /**
       * The public, unauthenticated pre-rollout form. Takes no token, so it
       * is the one method here a signed-out visitor can call.
       */
      submitPublic: (data: PublicGiftAidDeclarationRequest) =>
        client.post<ApiResponse<{ id: string; declaredAt: string }>>(
          '/api/public/gift-aid/declarations',
          data,
        ),

      /** The declaration wording, from the one shared renderer. */
      declarationText: () =>
        client.get<ApiResponse<GiftAidDeclarationTextResponse>>(
          '/api/public/gift-aid/declaration-text',
        ),

      // ── Admin (giftaid:admin at church scope) ──

      list: (params?: GiftAidListParams) => {
        const qs = new URLSearchParams();
        if (params?.page) qs.set('page', String(params.page));
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.status) qs.set('status', params.status);
        if (params?.branchId) qs.set('branchId', params.branchId);
        if (params?.search) qs.set('search', params.search);
        if (params?.unmatched) qs.set('unmatched', 'true');
        if (params?.sortOrder) qs.set('sortOrder', params.sortOrder);
        const query = qs.toString();
        return client.get<
          ApiResponse<{
            items: GiftAidDeclaration[];
            total: number;
            page: number;
            limit: number;
          }>
        >(`/api/gift-aid${query ? `?${query}` : ''}`);
      },

      /** Whole-register tally, unaffected by the table filters. */
      stats: () => client.get<ApiResponse<GiftAidStats>>('/api/gift-aid/stats'),

      get: (id: string) =>
        client.get<ApiResponse<GiftAidDeclaration>>(`/api/gift-aid/${encodeURIComponent(id)}`),

      /** Attach an unmatched declaration to its member. Link only. */
      match: (id: string, memberId: string) =>
        client.post<ApiResponse<GiftAidDeclaration>>(
          `/api/gift-aid/${encodeURIComponent(id)}/match`,
          { memberId },
        ),

      /** A cancellation that arrived by phone, letter, email or in person. */
      recordWithdrawal: (id: string, data: RecordGiftAidWithdrawalRequest) =>
        client.post<ApiResponse<GiftAidDeclaration>>(
          `/api/gift-aid/${encodeURIComponent(id)}/withdraw`,
          data,
        ),

      markInvalid: (id: string, reason: string) =>
        client.post<ApiResponse<GiftAidDeclaration>>(
          `/api/gift-aid/${encodeURIComponent(id)}/invalid`,
          { reason },
        ),

      /**
       * The on-screen register, paged. `registerCsv` below takes the whole
       * thing, and must keep doing so: a claim schedule cut at a page
       * boundary is corrupt and nothing downstream would notice.
       */
      register: (
        params?: { from?: string; status?: GiftAidStatus; branchId?: string } & PageParams,
      ) => {
        const qs = new URLSearchParams();
        if (params?.from) qs.set('from', params.from);
        if (params?.status) qs.set('status', params.status);
        if (params?.branchId) qs.set('branchId', params.branchId);
        setPaging(qs, params);
        const query = qs.toString();
        return client.get<ApiResponse<PaginatedResponse<GiftAidRegisterRow>>>(
          `/api/gift-aid/register${query ? `?${query}` : ''}`,
        );
      },

      /**
       * The register as a CSV blob.
       *
       * Fetched through the client, not opened as a URL in a new tab: the
       * route is behind `authMiddleware`, and a browser navigation carries no
       * Authorization header, so a window.open would simply 401. Same
       * reasoning as the members and forms exports above.
       */
      registerCsv: (params?: { from?: string; status?: GiftAidStatus; branchId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.from) qs.set('from', params.from);
        if (params?.status) qs.set('status', params.status);
        if (params?.branchId) qs.set('branchId', params.branchId);
        const query = qs.toString();
        return client.getBlob(`/api/gift-aid/register.csv${query ? `?${query}` : ''}`);
      },
    },

    /**
     * The pilot sign-up: a branch putting itself forward to go first.
     *
     * `submit` and `requirements` take no token. Everyone the form serves is
     * a branch leader answering before anyone at their branch has an account,
     * which is the whole ordering of the rollout.
     */
    pilotInterest: {
      requirements: () =>
        client.get<ApiResponse<PilotRequirementsResponse>>(
          '/api/public/pilot-interest/requirements',
        ),

      submit: (data: SubmitPilotInterestRequest) =>
        client.post<ApiResponse<{ submittedAt: string }>>(
          '/api/public/pilot-interest',
          data,
        ),
    },
  };
}

export type KairosApi = ReturnType<typeof createApiClient>;
