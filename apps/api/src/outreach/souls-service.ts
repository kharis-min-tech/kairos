import { eq, and, or, ilike, count, sql, inArray, exists, type SQL } from 'drizzle-orm';
import { toIsoOrNull } from '../lib/sql-dates';
import type { Database } from '@kairos/database';
import {
  souls,
  members,
  outreachPrograms,
  outreachParticipants,
  fellowships,
  fellowshipMembers,
  branchDepartments,
  departmentMembers,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from '@kairos/utils';
import { authHasCapability, branchIdsWithCapability } from '../lib/grants';
import { authHasAnyCapability, ANY_SCOPE } from '../lib/grants';
import { dispatchNotification } from '../notifications/service';
import { resolveBranchAuthority } from '../notifications/recipients';
import { NotificationEventType } from '@kairos/types';

function soulPortalUrl(soulId: string): string {
  const base = process.env['FRONTEND_URL'] ?? 'http://localhost:3002';
  return `${base}/souls/${soulId}`;
}

/**
 * Capture a new soul
 * - Auto-assigns to capturing worker
 * - Initializes status to 'New'
 * - Supports ad-hoc capture (outreach_id = null)
 * - Normalizes email to lowercase
 */
/**
 * A soul may be attributed to a fellowship, a department or an outreach
 * programme. Check the caller has standing over whichever they named.
 *
 * Capture itself is open to every member on purpose — anyone can lead someone
 * to Christ and record it, and the row self-assigns to the capturer. But the
 * three attribution ids arrived straight from the request body with nothing
 * checked, and `listSouls` shows a leader every soul carrying
 * `fellowshipId IN (fellowships they lead)`. So any member could write rows
 * into any leader's queue anywhere in the church by passing an id, and the
 * leader would have no way to tell those from souls their own team captured.
 *
 * The rule is "somewhere you belong": a member of the group, or someone whose
 * grants reach it. Not "somewhere you lead" — a member capturing a soul at
 * their own fellowship's outreach is the ordinary case this exists for.
 */
async function enforceCaptureAttribution(
  db: Database,
  auth: AuthContext,
  input: { outreachId?: string | null; fellowshipId?: string | null; branchDepartmentId?: string | null },
): Promise<void> {
  if (auth.systemRole === 'admin') return;

  if (input.fellowshipId) {
    const [row] = await db
      .select({ branchId: fellowships.branchId })
      .from(fellowships)
      .where(and(eq(fellowships.id, input.fellowshipId), eq(fellowships.isActive, true)));
    if (!row) throw new NotFoundError('Fellowship not found');

    const reaches =
      authHasCapability(auth, 'fellowship:write', {
        kind: 'fellowship',
        id: input.fellowshipId,
        branchId: row.branchId,
      }) || authHasCapability(auth, 'branch:write', { kind: 'branch', id: row.branchId });

    if (!reaches) {
      const [membership] = await db
        .select({ id: fellowshipMembers.id })
        .from(fellowshipMembers)
        .where(
          and(
            eq(fellowshipMembers.fellowshipId, input.fellowshipId),
            eq(fellowshipMembers.memberId, auth.memberId),
            eq(fellowshipMembers.isActive, true),
          ),
        );
      if (!membership) {
        throw new ForbiddenError('You can only attribute a soul to a fellowship you belong to');
      }
    }
  }

  if (input.branchDepartmentId) {
    const [row] = await db
      .select({ branchId: branchDepartments.branchId })
      .from(branchDepartments)
      .where(
        and(
          eq(branchDepartments.id, input.branchDepartmentId),
          eq(branchDepartments.isActive, true),
        ),
      );
    if (!row) throw new NotFoundError('Department not found');

    const reaches =
      authHasCapability(auth, 'department:write', {
        kind: 'department',
        id: input.branchDepartmentId,
        branchId: row.branchId,
      }) || authHasCapability(auth, 'branch:write', { kind: 'branch', id: row.branchId });

    if (!reaches) {
      const [membership] = await db
        .select({ id: departmentMembers.id })
        .from(departmentMembers)
        .where(
          and(
            eq(departmentMembers.branchDepartmentId, input.branchDepartmentId),
            eq(departmentMembers.memberId, auth.memberId),
            eq(departmentMembers.isActive, true),
          ),
        );
      if (!membership) {
        throw new ForbiddenError('You can only attribute a soul to a department you belong to');
      }
    }
  }

  // A programme is branch-scoped, so belonging to its branch is the test.
  if (input.outreachId) {
    const [row] = await db
      .select({ branchId: outreachPrograms.branchId })
      .from(outreachPrograms)
      .where(eq(outreachPrograms.id, input.outreachId));
    if (!row) throw new NotFoundError('Outreach program not found');
    if (
      row.branchId !== auth.branchId &&
      !authHasCapability(auth, 'branch:write', { kind: 'branch', id: row.branchId })
    ) {
      throw new ForbiddenError('You can only attribute a soul to a programme in your branch');
    }
  }
}

export async function captureSoul(
  db: Database,
  input: {
    outreachId?: string | null;
    firstName: string;
    lastName: string;
    phone: string;
    email?: string;
    address?: string;
    city?: string;
    gender?: 'Male' | 'Female';
    ageRange?: string;
    notes?: string;
    fellowshipId?: string | null;
    branchDepartmentId?: string | null;
  },
  auth: AuthContext,
) {
  await enforceCaptureAttribution(db, auth, input);

  const [soul] = await db
    .insert(souls)
    .values({
      outreachId: input.outreachId ?? null,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      email: input.email ? input.email.toLowerCase() : null,
      address: input.address ?? null,
      city: input.city ?? null,
      gender: input.gender ?? null,
      ageRange: input.ageRange ?? null,
      assignedMemberId: auth.memberId,
      fellowshipId: input.fellowshipId ?? null,
      branchDepartmentId: input.branchDepartmentId ?? null,
      status: 'New',
      notes: input.notes ?? null,
    })
    .returning();

  return soul;
}

/**
 * Update soul status
 * - Allows all six status values
 * - Supports bidirectional transitions
 * - Requires converted_to_member_id for 'Converted' status
 * - Normalizes status value (trim)
 */
export async function updateSoulStatus(
  db: Database,
  soulId: string,
  input: {
    status: string;
    convertedToMemberId?: string;
  },
  auth: AuthContext,
) {
  // Normalize status
  const status = input.status.trim();

  // Validate status
  const validStatuses = ['New', 'Following Up', 'Interested', 'Not Interested', 'Converted', 'Lost Contact'];
  if (!validStatuses.includes(status)) {
    throw new ValidationError(`Invalid status. Must be one of: ${validStatuses.join(', ')}`);
  }

  // Require converted_to_member_id for Converted status
  if (status === 'Converted' && !input.convertedToMemberId) {
    throw new ValidationError('converted_to_member_id is required when status is Converted');
  }

  // Verify soul exists + capture pre-change state for notifications
  const [existing] = await db
    .select({
      id: souls.id,
      status: souls.status,
      firstName: souls.firstName,
      lastName: souls.lastName,
      assignedMemberId: souls.assignedMemberId,
      outreachId: souls.outreachId,
    })
    .from(souls)
    .where(eq(souls.id, soulId));

  if (!existing) {
    throw new NotFoundError('Soul not found');
  }

  // Update status
  const [updated] = await db
    .update(souls)
    .set({
      status,
      convertedToMemberId: input.convertedToMemberId ?? null,
      updatedAt: sql`NOW()`,
    })
    .where(eq(souls.id, soulId))
    .returning();

  if (existing.status !== status) {
    let branchId: string | null = null;
    if (existing.outreachId) {
      const [program] = await db
        .select({ branchId: outreachPrograms.branchId })
        .from(outreachPrograms)
        .where(eq(outreachPrograms.id, existing.outreachId));
      branchId = program?.branchId ?? null;
    }
    const [actor] = await db
      .select({ firstName: members.firstName, lastName: members.lastName })
      .from(members)
      .where(eq(members.id, auth.memberId));
    const actorName = actor ? `${actor.firstName} ${actor.lastName ?? ''}`.trim() : null;

    const recipients = new Set<string>();
    if (existing.assignedMemberId) recipients.add(existing.assignedMemberId);
    if (branchId) {
      const branchAuth = await resolveBranchAuthority(db, branchId);
      branchAuth.forEach((id) => recipients.add(id));
    }
    recipients.delete(auth.memberId);

    await dispatchNotification(db, {
      eventType: NotificationEventType.WorkflowSoulStatusChanged,
      recipientMemberIds: Array.from(recipients),
      branchId: branchId ?? undefined,
      subjectType: 'soul',
      subjectId: soulId,
      payload: {
        soulName: `${existing.firstName} ${existing.lastName ?? ''}`.trim(),
        fromStatus: existing.status,
        toStatus: status,
        changedByName: actorName,
        portalUrl: soulPortalUrl(soulId),
      },
    });
  }

  return updated;
}

/**
 * Build the role-scoped WHERE clause for any souls query. Returns undefined
 * for admins (no restriction). Assumes the calling query joins
 * outreachPrograms and members onto souls — the standard shape across
 * souls-service and the souls dashboard.
 *
 *   admin                              → no filter
 *   branch:read (BranchAdmin / BDA)    → branch-wide via program OR member
 *   fellowship:read / department:read
 *     (without branch:read)            → scoped to fellowships / depts the
 *                                        caller leads or co-leads, plus their
 *                                        own assigned souls (5 connection paths)
 *   everyone else                      → assigned-to-self only
 *
 * Async because the leader-scoped branch queries the DB to resolve the
 * caller's led fellowships and departments.
 */
/** The fellowships and departments this caller leads or co-leads. */
export type LedGroups = { fellowshipIds: string[]; departmentIds: string[] };

/**
 * Lifted out of `buildSoulsScopeFilter` and `listSouls`, which each held a
 * byte-identical copy, and now also feeds reassignment.
 */
export async function ledGroupIds(db: Database, auth: AuthContext): Promise<LedGroups> {
  const [fellowshipRows, departmentRows] = await Promise.all([
    db
      .select({ id: fellowships.id })
      .from(fellowships)
      .where(
        and(
          eq(fellowships.isActive, true),
          or(eq(fellowships.leaderId, auth.memberId), eq(fellowships.coLeaderId, auth.memberId))!,
        ),
      ),
    db
      .select({ id: branchDepartments.id })
      .from(branchDepartments)
      .where(
        and(
          eq(branchDepartments.isActive, true),
          or(
            eq(branchDepartments.leadMemberId, auth.memberId),
            eq(branchDepartments.deputyMemberId, auth.memberId),
          )!,
        ),
      ),
  ]);
  return {
    fellowshipIds: fellowshipRows.map((r) => r.id),
    departmentIds: departmentRows.map((r) => r.id),
  };
}

export function leadsNothing(led: LedGroups): boolean {
  return led.fellowshipIds.length === 0 && led.departmentIds.length === 0;
}

/**
 * Which of these souls the caller can see, decided by the list's own filter.
 *
 * One query for the whole set, so the caller's reach is established without a
 * second copy of the rule living anywhere. The joins match what
 * `buildSoulsScopeFilter` assumes.
 */
async function reachableSoulIds(
  db: Database,
  auth: AuthContext,
  soulIds: string[],
): Promise<Set<string>> {
  if (soulIds.length === 0) return new Set();

  // No filter means a platform admin or a church-scope grant: everything is
  // reachable, so there is nothing to ask the database.
  const scopeFilter = await buildSoulsScopeFilter(db, auth);
  if (!scopeFilter) return new Set(soulIds);

  const rows = await db
    .select({ id: souls.id })
    .from(souls)
    .leftJoin(outreachPrograms, eq(souls.outreachId, outreachPrograms.id))
    .leftJoin(members, eq(souls.assignedMemberId, members.id))
    .where(and(inArray(souls.id, soulIds), scopeFilter));

  return new Set(rows.map((r) => r.id));
}

/** Is this member an active member of one of the groups the caller leads? */
async function memberIsInLedGroup(
  db: Database,
  memberId: string,
  led: LedGroups,
): Promise<boolean> {
  if (led.fellowshipIds.length > 0) {
    const [row] = await db
      .select({ id: fellowshipMembers.id })
      .from(fellowshipMembers)
      .where(
        and(
          eq(fellowshipMembers.memberId, memberId),
          eq(fellowshipMembers.isActive, true),
          inArray(fellowshipMembers.fellowshipId, led.fellowshipIds),
        ),
      );
    if (row) return true;
  }
  if (led.departmentIds.length > 0) {
    const [row] = await db
      .select({ id: departmentMembers.id })
      .from(departmentMembers)
      .where(
        and(
          eq(departmentMembers.memberId, memberId),
          eq(departmentMembers.isActive, true),
          inArray(departmentMembers.branchDepartmentId, led.departmentIds),
        ),
      );
    if (row) return true;
  }
  return false;
}

/**
 * Reassignment, for a fellowship or department lead rather than branch
 * leadership (the user's decision, 11/12/2026).
 *
 * The bound is the TARGET, not the source. A lead may hand a soul they can
 * already see to one of their own people, and nowhere else, so the power
 * cannot be used to move a soul out of anyone's reach — only to spread the
 * follow-up around the group that is already carrying it. That matches the
 * standing rule that being assigned a person is what lets you follow them
 * up: this is how a lead of fifty puts a name in front of someone who can
 * actually ring it.
 *
 * Converting a soul into an attendee record stays with branch leadership,
 * because it mints a login and skips the signup approval queue.
 */
async function enforceGroupLeadReassign(
  db: Database,
  auth: AuthContext,
  soulIds: string[],
  assignedMemberId: string,
): Promise<void> {
  const led = await ledGroupIds(db, auth);
  if (leadsNothing(led)) {
    throw new ForbiddenError('You can only reassign souls from a branch you administer');
  }

  const reachable = await reachableSoulIds(db, auth, soulIds);
  if (soulIds.some((id) => !reachable.has(id))) {
    throw new ForbiddenError('You can only reassign souls connected to your own group');
  }

  if (!(await memberIsInLedGroup(db, assignedMemberId, led))) {
    throw new ForbiddenError(
      'You can only assign souls to members of your own fellowship or department',
    );
  }
}

/**
 * Does this caller administer the branch a soul sits in?
 *
 * Souls are an administrative pipeline: a caller holding no grant sees
 * nothing here except what is assigned to them, so the reach is
 * `branchIdsWithCapability` and NOT `branchIdsVisibleFor` — standing in a
 * branch earns you nothing over its souls, and a grant over another branch
 * does not relocate you.
 *
 * `branchId` is nullable because an ad-hoc soul has no outreach programme and
 * so no programme branch. A null branch is never "reachable": those souls are
 * held by their assignee.
 */
export function reachesSoulBranch(
  auth: AuthContext,
  branchId: string | null | undefined,
): boolean {
  const reach = branchIdsWithCapability(auth, 'branch:read');
  return reach === 'all' || (!!branchId && reach.includes(branchId));
}

export async function buildSoulsScopeFilter(
  db: Database,
  auth: AuthContext,
): Promise<SQL | undefined> {

  if (auth.systemRole === 'admin') return undefined;

  // The branches the caller is actually granted over, not `auth.branchId`.
  // The scope-less check was true for a grant over any branch and then
  // filtered by the caller's HOME branch, so a Branch Data Admin granted over
  // Freetown read London Central — their home — and could not read Freetown.
  // See `branchIdsWithCapability`.
  const branchReach = branchIdsWithCapability(auth, 'branch:read');
  if (branchReach === 'all') return undefined;
  if (branchReach.length > 0) {
    return or(
      inArray(outreachPrograms.branchId, branchReach),
      inArray(members.homeBranchId, branchReach),
      // A soul assigned to you is yours to see wherever it sits. Previously
      // implicit, because the filter was your own branch.
      eq(souls.assignedMemberId, auth.memberId),
    );
  }

  if (authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read')) {
    const { fellowshipIds: ledFellowshipIds, departmentIds: ledDepartmentIds } =
      await ledGroupIds(db, auth);

    if (ledFellowshipIds.length === 0 && ledDepartmentIds.length === 0) {
      return eq(souls.assignedMemberId, auth.memberId);
    }

    const groupMemberIds = sql`(
      SELECT ${fellowshipMembers.memberId} FROM ${fellowshipMembers}
      WHERE ${fellowshipMembers.isActive} = true
      ${ledFellowshipIds.length > 0
        ? sql`AND ${inArray(fellowshipMembers.fellowshipId, ledFellowshipIds)}`
        : sql`AND false`}
      UNION
      SELECT ${departmentMembers.memberId} FROM ${departmentMembers}
      WHERE ${departmentMembers.isActive} = true
      ${ledDepartmentIds.length > 0
        ? sql`AND ${inArray(departmentMembers.branchDepartmentId, ledDepartmentIds)}`
        : sql`AND false`}
    )`;

    const orParts: SQL[] = [
      eq(souls.assignedMemberId, auth.memberId),
      sql`${souls.assignedMemberId} IN ${groupMemberIds}`,
      exists(
        db
          .select({ one: sql`1` })
          .from(outreachPrograms)
          .where(
            and(
              eq(outreachPrograms.id, souls.outreachId),
              sql`${outreachPrograms.coordinatorId} IN ${groupMemberIds}`,
            ),
          ),
      ),
      exists(
        db
          .select({ one: sql`1` })
          .from(outreachParticipants)
          .where(
            and(
              eq(outreachParticipants.outreachId, souls.outreachId),
              sql`${outreachParticipants.memberId} IN ${groupMemberIds}`,
            ),
          ),
      ),
    ];
    if (ledFellowshipIds.length > 0) {
      orParts.push(inArray(souls.fellowshipId, ledFellowshipIds));
    }
    if (ledDepartmentIds.length > 0) {
      orParts.push(inArray(souls.branchDepartmentId, ledDepartmentIds));
    }
    const programAttributionConds: SQL[] = [];
    if (ledFellowshipIds.length > 0) {
      programAttributionConds.push(inArray(outreachPrograms.fellowshipId, ledFellowshipIds));
    }
    if (ledDepartmentIds.length > 0) {
      programAttributionConds.push(
        inArray(outreachPrograms.branchDepartmentId, ledDepartmentIds),
      );
    }
    if (programAttributionConds.length > 0) {
      orParts.push(
        exists(
          db
            .select({ one: sql`1` })
            .from(outreachPrograms)
            .where(
              and(
                eq(outreachPrograms.id, souls.outreachId),
                or(...programAttributionConds)!,
              ),
            ),
        ),
      );
    }
    return or(...orParts);
  }

  return eq(souls.assignedMemberId, auth.memberId);
}

/**
 * List souls with pagination and filters
 * - Uses LEFT JOIN to include ad-hoc souls
 * - Applies role-based filtering (Member: assigned only, Pastor: branch only, Admin: all)
 * - Supports search by name, phone, email
 * - Calculates overdue indicators
 */
export async function listSouls(
  db: Database,
  auth: AuthContext,
  query: {
    page: number;
    limit: number;
    search?: string;
    status?: string;
    assignedMemberId?: string;
    outreachId?: string;
    overdueOnly?: boolean;
    branchId?: string;
    fellowshipId?: string;
    branchDepartmentId?: string;
  },
) {
  const conditions: SQL[] = [];

  // The branches this caller is GRANTED branch:read over. Not `auth.branchId`
  // — see `branchIdsWithCapability` for why the scope-less check read the
  // caller's home branch rather than the one they were given.
  const branchReach = branchIdsWithCapability(auth, 'branch:read');
  const readableBranchIds = branchReach === 'all' ? [] : branchReach;

  // RBAC Phase 4c filtering: admin → no filter (shim); BSA/BDA → branch-wide;
  // fellowship/dept leader → leader-scoped; everyone else → only assigned.
  if (auth.systemRole === 'admin' || branchReach === 'all') {
    // no scope filter — a platform admin, or a church-scope grant, sees all
  } else if (readableBranchIds.length > 0) {
    // Branch-tier admins see souls in the branches they are granted over —
    // via the program OR via the assignee — plus anything assigned to them,
    // which was previously implicit because the filter was their own branch.
    conditions.push(
      or(
        inArray(outreachPrograms.branchId, readableBranchIds),
        inArray(members.homeBranchId, readableBranchIds),
        eq(souls.assignedMemberId, auth.memberId),
      )!,
    );
  } else if (authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read')) {
    // Leaders see souls connected to fellowships / departments they lead OR co-lead.
    // Connection paths (any one is enough):
    //   1. The soul is assigned to ME directly.
    //   2. The soul is assigned to a member of one of MY fellowships/depts.
    //   3. The soul's outreach program coordinator is a member of one of MY groups.
    //   4. The soul's outreach program has a participant who is a member of one of MY groups.
    //   5. The outreach program OR the soul itself is directly attributed to one of MY groups.
    const { fellowshipIds: ledFellowshipIds, departmentIds: ledDepartmentIds } =
      await ledGroupIds(db, auth);

    if (ledFellowshipIds.length === 0 && ledDepartmentIds.length === 0) {
      // Leader doesn't lead any group — fall back to own-assigned souls.
      conditions.push(eq(souls.assignedMemberId, auth.memberId));
    } else {
      const groupMemberIds = sql`(
        SELECT ${fellowshipMembers.memberId} FROM ${fellowshipMembers}
        WHERE ${fellowshipMembers.isActive} = true
        ${ledFellowshipIds.length > 0
          ? sql`AND ${inArray(fellowshipMembers.fellowshipId, ledFellowshipIds)}`
          : sql`AND false`}
        UNION
        SELECT ${departmentMembers.memberId} FROM ${departmentMembers}
        WHERE ${departmentMembers.isActive} = true
        ${ledDepartmentIds.length > 0
          ? sql`AND ${inArray(departmentMembers.branchDepartmentId, ledDepartmentIds)}`
          : sql`AND false`}
      )`;

      const orParts: SQL[] = [
        // Path 1: assigned to me
        eq(souls.assignedMemberId, auth.memberId),
        // Path 2: assigned to a group member
        sql`${souls.assignedMemberId} IN ${groupMemberIds}`,
        // Path 3: program coordinator is a group member
        exists(
          db
            .select({ one: sql`1` })
            .from(outreachPrograms)
            .where(
              and(
                eq(outreachPrograms.id, souls.outreachId),
                sql`${outreachPrograms.coordinatorId} IN ${groupMemberIds}`,
              ),
            ),
        ),
        // Path 4: program has a participant who is a group member
        exists(
          db
            .select({ one: sql`1` })
            .from(outreachParticipants)
            .where(
              and(
                eq(outreachParticipants.outreachId, souls.outreachId),
                sql`${outreachParticipants.memberId} IN ${groupMemberIds}`,
              ),
            ),
        ),
      ];
      // Path 5a: direct attribution on the soul itself
      if (ledFellowshipIds.length > 0) {
        orParts.push(inArray(souls.fellowshipId, ledFellowshipIds));
      }
      if (ledDepartmentIds.length > 0) {
        orParts.push(inArray(souls.branchDepartmentId, ledDepartmentIds));
      }
      // Path 5b: direct attribution on the program
      const programAttributionConds: SQL[] = [];
      if (ledFellowshipIds.length > 0) {
        programAttributionConds.push(inArray(outreachPrograms.fellowshipId, ledFellowshipIds));
      }
      if (ledDepartmentIds.length > 0) {
        programAttributionConds.push(
          inArray(outreachPrograms.branchDepartmentId, ledDepartmentIds),
        );
      }
      if (programAttributionConds.length > 0) {
        orParts.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(outreachPrograms)
              .where(
                and(
                  eq(outreachPrograms.id, souls.outreachId),
                  or(...programAttributionConds)!,
                ),
              ),
          ),
        );
      }
      conditions.push(or(...orParts)!);
    }
  } else {
    // RBAC Phase 4c: plain members see only souls assigned to them.
    conditions.push(eq(souls.assignedMemberId, auth.memberId));
  }
  // Admin sees all (no condition pushed in the admin branch above)

  // Filters
  if (query.status) {
    conditions.push(eq(souls.status, query.status));
  }

  // Branch filter — useful for admin (and harmless for everyone else; their role
  // scope already constrains the result, this just narrows further).
  if (query.branchId) {
    conditions.push(
      or(
        eq(outreachPrograms.branchId, query.branchId),
        eq(members.homeBranchId, query.branchId),
      )!,
    );
  }

  // Fellowship attribution filter — covers BOTH direct soul attribution AND
  // the soul being assigned to a member of that fellowship.
  if (query.fellowshipId) {
    conditions.push(
      or(
        eq(souls.fellowshipId, query.fellowshipId),
        eq(outreachPrograms.fellowshipId, query.fellowshipId),
        exists(
          db
            .select({ one: sql`1` })
            .from(fellowshipMembers)
            .where(
              and(
                eq(fellowshipMembers.memberId, souls.assignedMemberId),
                eq(fellowshipMembers.fellowshipId, query.fellowshipId),
                eq(fellowshipMembers.isActive, true),
              ),
            ),
        ),
      )!,
    );
  }

  // Department attribution filter — symmetric to fellowship.
  if (query.branchDepartmentId) {
    conditions.push(
      or(
        eq(souls.branchDepartmentId, query.branchDepartmentId),
        eq(outreachPrograms.branchDepartmentId, query.branchDepartmentId),
        exists(
          db
            .select({ one: sql`1` })
            .from(departmentMembers)
            .where(
              and(
                eq(departmentMembers.memberId, souls.assignedMemberId),
                eq(departmentMembers.branchDepartmentId, query.branchDepartmentId),
                eq(departmentMembers.isActive, true),
              ),
            ),
        ),
      )!,
    );
  }

  if (query.assignedMemberId) {
    conditions.push(eq(souls.assignedMemberId, query.assignedMemberId));
  }

  if (query.outreachId) {
    conditions.push(eq(souls.outreachId, query.outreachId));
  }

  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      or(
        ilike(souls.firstName, term),
        ilike(souls.lastName, term),
        ilike(souls.phone, term),
        ilike(souls.email, term),
      )!,
    );
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.limit;

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: souls.id,
        outreachId: souls.outreachId,
        outreachName: outreachPrograms.programName,
        firstName: souls.firstName,
        lastName: souls.lastName,
        phone: souls.phone,
        email: souls.email,
        address: souls.address,
        city: souls.city,
        gender: souls.gender,
        ageRange: souls.ageRange,
        assignedMemberId: souls.assignedMemberId,
        assignedMemberName: sql<string>`CONCAT(${members.firstName}, ' ', ${members.lastName})`,
        convertedToMemberId: souls.convertedToMemberId,
        status: souls.status,
        notes: souls.notes,
        createdAt: souls.createdAt,
        updatedAt: souls.updatedAt,
        lastFollowUpDate: sql<Date | string | null>`(
          SELECT MAX(follow_up_date) 
          FROM follow_ups 
          WHERE follow_ups.soul_id = ${souls.id}
        )`,
        daysSinceLastFollowUp: sql<number>`(
          SELECT EXTRACT(DAY FROM NOW() - MAX(follow_up_date))::integer
          FROM follow_ups 
          WHERE follow_ups.soul_id = ${souls.id}
        )`,
      })
      .from(souls)
      .leftJoin(outreachPrograms, eq(souls.outreachId, outreachPrograms.id))
      .leftJoin(members, eq(souls.assignedMemberId, members.id))
      .where(where)
      .limit(query.limit)
      .offset(offset)
      .orderBy(souls.createdAt),
    db
      .select({ count: count() })
      .from(souls)
      .leftJoin(outreachPrograms, eq(souls.outreachId, outreachPrograms.id))
      .leftJoin(members, eq(souls.assignedMemberId, members.id))
      .where(where),
  ]);

  return {
    // lastFollowUpDate comes out of a correlated subquery, so Drizzle's type
    // mappers never touch it and the driver may hand back a Date or a string.
    // Normalise before it crosses JSON, or the wire shape depends on the
    // driver — see lib/sql-dates.ts.
    data: rows.map((r) => ({ ...r, lastFollowUpDate: toIsoOrNull(r.lastFollowUpDate) })),
    meta: {
      page: query.page,
      limit: query.limit,
      total: total!.count,
      totalPages: Math.ceil(total!.count / query.limit),
    },
  };
}

/**
 * Get a single soul with details
 */
export async function getSoul(
  db: Database,
  soulId: string,
  auth: AuthContext,
) {
  const [soul] = await db
    .select({
      id: souls.id,
      outreachId: souls.outreachId,
      outreachName: outreachPrograms.programName,
      firstName: souls.firstName,
      lastName: souls.lastName,
      phone: souls.phone,
      email: souls.email,
      address: souls.address,
      city: souls.city,
      gender: souls.gender,
      ageRange: souls.ageRange,
      assignedMemberId: souls.assignedMemberId,
      assignedMemberName: sql<string>`CONCAT(${members.firstName}, ' ', ${members.lastName})`,
      convertedToMemberId: souls.convertedToMemberId,
      status: souls.status,
      notes: souls.notes,
      createdAt: souls.createdAt,
      updatedAt: souls.updatedAt,
      lastFollowUpDate: sql<Date | string | null>`(
        SELECT MAX(follow_up_date) 
        FROM follow_ups 
        WHERE follow_ups.soul_id = ${souls.id}
      )`,
      daysSinceLastFollowUp: sql<number>`(
        SELECT EXTRACT(DAY FROM NOW() - MAX(follow_up_date))::integer
        FROM follow_ups 
        WHERE follow_ups.soul_id = ${souls.id}
      )`,
    })
    .from(souls)
    .leftJoin(outreachPrograms, eq(souls.outreachId, outreachPrograms.id))
    .leftJoin(members, eq(souls.assignedMemberId, members.id))
    .where(eq(souls.id, soulId));

  if (!soul) {
    throw new NotFoundError('Soul not found');
  }

  // Access control, decided by the SAME filter the list uses, so a soul can
  // never appear in someone's list and then 403 when they open it.
  //
  // What was here did the opposite, twice over:
  //   - `effectiveRole === 'member'` is true for everyone who is not a
  //     platform admin, so a Branch Data Admin or a fellowship leader was
  //     refused every soul not personally assigned to them, while the list
  //     showed them their whole branch or their whole group.
  //   - the branch check that followed compared the soul's branch with
  //     `auth.branchId`, so the one branch a grant-holder was granted over
  //     was the one branch whose souls they could not open.
  //
  // This query carries the same joins the filter assumes, which is why it can
  // be applied here unchanged.
  const reachable = await reachableSoulIds(db, auth, [soulId]);
  if (!reachable.has(soulId)) {
    throw new ForbiddenError(
      'You can only access souls assigned to you or in a branch you administer',
    );
  }

  return { ...soul, lastFollowUpDate: toIsoOrNull(soul.lastFollowUpDate) };
}

/**
 * Reassign a soul to a different worker
 * - Validates new member is active
 * - Enforces branch constraints for Pastor
 * - Preserves follow-up history
 */
export async function reassignSoul(
  db: Database,
  soulId: string,
  input: { assignedMemberId: string },
  auth: AuthContext,
) {
  // Get soul with branch info
  const [soul] = await db
    .select({
      id: souls.id,
      assignedMemberId: souls.assignedMemberId,
      branchId: outreachPrograms.branchId,
      firstName: souls.firstName,
      lastName: souls.lastName,
    })
    .from(souls)
    .leftJoin(outreachPrograms, eq(souls.outreachId, outreachPrograms.id))
    .where(eq(souls.id, soulId));

  if (!soul) {
    throw new NotFoundError('Soul not found');
  }

  // Two ways to reassign. Branch leadership over the soul's branch may move
  // it anywhere in that branch; a fellowship or department lead may hand a
  // soul they can already see to one of their OWN members, and nowhere else.
  //
  // Both ends are checked against the branches the caller is GRANTED over,
  // never the branch they happen to stand in. Note what the old condition did
  // to a caller with no grants at all: `effectiveRole !== 'admin'` was true
  // and `authHasAnyCapability` was false, so both checks were skipped
  // entirely. The router's own gate was what stopped an ordinary member
  // reassigning any soul in the church, and that gate is replaced by this
  // one, so the check has to hold on its own now.
  const branchLed = reachesSoulBranch(auth, soul.branchId);

  // Validate new member
  const [newMember] = await db
    .select({ id: members.id, homeBranchId: members.homeBranchId })
    .from(members)
    .where(and(eq(members.id, input.assignedMemberId), eq(members.isActive, true)));

  if (!newMember) {
    throw new ValidationError('New assigned member not found or inactive');
  }

  if (branchLed) {
    if (!reachesSoulBranch(auth, newMember.homeBranchId)) {
      throw new ForbiddenError(
        'You can only assign souls to members from a branch you administer',
      );
    }
  } else {
    await enforceGroupLeadReassign(db, auth, [soulId], input.assignedMemberId);
  }

  // Update assignment
  const [updated] = await db
    .update(souls)
    .set({
      assignedMemberId: input.assignedMemberId,
      updatedAt: sql`NOW()`,
    })
    .where(eq(souls.id, soulId))
    .returning();

  if (soul.assignedMemberId !== input.assignedMemberId) {
    const [actor] = await db
      .select({ firstName: members.firstName, lastName: members.lastName })
      .from(members)
      .where(eq(members.id, auth.memberId));
    const actorName = actor ? `${actor.firstName} ${actor.lastName ?? ''}`.trim() : null;

    await dispatchNotification(db, {
      eventType: NotificationEventType.WorkflowSoulAssigned,
      recipientMemberIds: [input.assignedMemberId],
      branchId: soul.branchId ?? undefined,
      subjectType: 'soul',
      subjectId: soulId,
      payload: {
        soulName: `${soul.firstName} ${soul.lastName ?? ''}`.trim(),
        assignedByName: actorName,
        portalUrl: soulPortalUrl(soulId),
      },
    });
  }

  return updated;
}

/**
 * Search souls by name, phone, or email
 */
export async function searchSouls(
  db: Database,
  searchTerm: string,
  auth: AuthContext,
) {
  return listSouls(db, auth, {
    page: 1,
    limit: 50,
    search: searchTerm,
  });
}

/**
 * Filter souls by status
 */
export async function filterSoulsByStatus(
  db: Database,
  status: string,
  auth: AuthContext,
) {
  return listSouls(db, auth, {
    page: 1,
    limit: 100,
    status,
  });
}

/**
 * Bulk reassign multiple souls to a worker
 * - Validates all soul IDs exist
 * - Validates new member is active
 * - Enforces branch constraints for Pastor/Leader
 * - Returns count of successfully reassigned souls
 */
export async function bulkReassignSouls(
  db: Database,
  input: {
    soulIds: string[];
    assignedMemberId: string;
  },
  auth: AuthContext,
) {
  if (!input.soulIds || input.soulIds.length === 0) {
    throw new ValidationError('At least one soul ID is required');
  }

  // Validate new member
  const [newMember] = await db
    .select({ id: members.id, homeBranchId: members.homeBranchId })
    .from(members)
    .where(and(eq(members.id, input.assignedMemberId), eq(members.isActive, true)));

  if (!newMember) {
    throw new ValidationError('New assigned member not found or inactive');
  }

  // Get all souls with branch info
  const soulsList = await db
    .select({
      id: souls.id,
      branchId: outreachPrograms.branchId,
      assignedMemberBranchId: members.homeBranchId,
    })
    .from(souls)
    .leftJoin(outreachPrograms, eq(souls.outreachId, outreachPrograms.id))
    .leftJoin(members, eq(souls.assignedMemberId, members.id))
    .where(inArray(souls.id, input.soulIds));

  if (soulsList.length === 0) {
    throw new NotFoundError('No souls found with provided IDs');
  }

  // Every soul in the batch must be one the caller may move: in a branch they
  // administer, reached through its programme or its current assignee, or
  // else connected to a group they lead with the target inside that group.
  //
  // One soul outside that set fails the whole call rather than being skipped
  // silently, which is the existing behaviour and the right one: a bulk
  // reassign that quietly dropped rows would look like it had worked.
  const outsideBranchReach = soulsList.filter(
    (soul) =>
      !reachesSoulBranch(auth, soul.branchId) &&
      !reachesSoulBranch(auth, soul.assignedMemberBranchId),
  );

  if (outsideBranchReach.length === 0) {
    if (!reachesSoulBranch(auth, newMember.homeBranchId)) {
      throw new ForbiddenError(
        'You can only assign souls to members from a branch you administer',
      );
    }
  } else {
    // The group-lead path has to vouch for the WHOLE batch, not just the
    // souls that fell outside the branch reach: a lead may only ever hand
    // souls to their own members, so a mixed batch is still bounded by the
    // target check.
    await enforceGroupLeadReassign(
      db,
      auth,
      soulsList.map((soul) => soul.id),
      input.assignedMemberId,
    );
  }

  // Bulk update
  const result = await db
    .update(souls)
    .set({
      assignedMemberId: input.assignedMemberId,
      updatedAt: sql`NOW()`,
    })
    .where(inArray(souls.id, input.soulIds))
    .returning({ id: souls.id });

  return {
    reassignedCount: result.length,
    soulIds: result.map((s) => s.id),
  };
}

/**
 * Export souls to CSV
 */
/**
 * Exporting is for leadership of some tier, and the rows are then scoped by
 * `buildSoulsScopeFilter` to exactly what the caller could already read.
 *
 * The capability check here is deliberately UNSCOPED: the question is "are
 * you any kind of leader", not "over which branch", because the branch answer
 * is the filter's job. Marked for `ANY_SCOPE` when PR 7 makes the third
 * argument required.
 *
 * It replaces a router check reading
 *     ['admin', 'pastor', 'leader'].includes(effectiveRole)
 * which refused everyone but a platform admin, since `effectiveRole` is only
 * ever 'admin' or 'member'.
 */
export function enforceSoulsExport(auth: AuthContext): void {
  if (
    auth.systemRole !== 'admin' &&
    !authHasAnyCapability(auth, ANY_SCOPE, 'branch:read', 'fellowship:read', 'department:read')
  ) {
    throw new ForbiddenError('Only branch or group leadership can export souls');
  }
}

export async function exportSoulsToCSV(
  db: Database,
  auth: AuthContext,
  filters?: {
    status?: string;
    outreachId?: string;
    assignedMemberId?: string;
  },
): Promise<string> {
  const result = await listSouls(db, auth, {
    page: 1,
    limit: 10000,
    ...filters,
  });

  const headers = [
    'firstName',
    'lastName',
    'phone',
    'email',
    'address',
    'city',
    'gender',
    'ageRange',
    'status',
    'assignedMemberName',
    'outreachName',
    'createdAt',
  ];

  const escapeCSV = (value: unknown): string => {
    const s = value === null || value === undefined ? '' : String(value);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines = [
    headers.join(','),
    ...result.data.map((soul) =>
      headers.map((h) => escapeCSV((soul as Record<string, unknown>)[h])).join(',')
    ),
  ];

  return lines.join('\n');
}
