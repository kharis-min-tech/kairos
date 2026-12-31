import { eq, and, or, ilike, count, sql, inArray, type SQL } from 'drizzle-orm';
import {
  authHasCapability,
  branchIdsVisibleFor,
  branchIdsWithCapability,
} from '../lib/grants';
import type { Database } from '@kairos/database';
import {
  outreachPrograms,
  members,
  branches,
  branchDepartments,
  fellowships,
  outreachParticipants,
  souls,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  ValidationError,
} from '@kairos/utils';

/**
 * Who may create or change an outreach programme.
 *
 * A programme always belongs to exactly one branch, and may additionally be
 * attributed to one fellowship or one branch department inside that branch.
 * That attribution is how a fellowship runs its own outreach campaign (the
 * user's decision, 11/12/2026): the programme is the fellowship's, tied to
 * the branch the fellowship sits in. Both columns already existed for it,
 * carrying the note "used to scope souls into leader views".
 *
 * So there are two ways to pass:
 *   - branch leadership over the programme's branch, attributed or not;
 *   - a fellowship or department lead, for their OWN group, and only when
 *     that group belongs to the programme's branch.
 *
 * The attribution is validated for everybody, branch leadership included: a
 * Bristol pastor must not hang a Chatham fellowship off a Bristol programme,
 * because `fellowshipId` is what scopes souls into leader views downstream.
 *
 * This replaces a router check reading
 *     ['admin', 'pastor', 'leader'].includes(effectiveRole)
 * against a value that is only ever 'admin' or 'member'. 'member' was not in
 * the list, so every Main Pastor and every branch admin was refused, and only
 * a platform admin could create a programme at all.
 */
type ProgramTarget = {
  branchId: string;
  fellowshipId?: string | null;
  branchDepartmentId?: string | null;
};

/**
 * The attribution must name a group inside the programme's own branch.
 *
 * Checked for every caller, branch leadership included, and separately from
 * authorisation: a coordinator who may edit their own programme still must
 * not point it at another branch's fellowship.
 */
async function validateProgramAttribution(db: Database, target: ProgramTarget): Promise<void> {
  if (target.fellowshipId) {
    const [row] = await db
      .select({ branchId: fellowships.branchId })
      .from(fellowships)
      .where(and(eq(fellowships.id, target.fellowshipId), eq(fellowships.isActive, true)));
    if (!row) throw new NotFoundError('Fellowship not found');
    if (row.branchId !== target.branchId) {
      throw new ValidationError('That fellowship belongs to a different branch');
    }
  }

  if (target.branchDepartmentId) {
    const [row] = await db
      .select({ branchId: branchDepartments.branchId })
      .from(branchDepartments)
      .where(
        and(
          eq(branchDepartments.id, target.branchDepartmentId),
          eq(branchDepartments.isActive, true),
        ),
      );
    if (!row) throw new NotFoundError('Department not found');
    if (row.branchId !== target.branchId) {
      throw new ValidationError('That department belongs to a different branch');
    }
  }
}

async function enforceProgramWrite(
  db: Database,
  auth: AuthContext,
  target: ProgramTarget,
): Promise<void> {
  await validateProgramAttribution(db, target);

  if (authHasCapability(auth, 'branch:write', { kind: 'branch', id: target.branchId })) return;

  if (target.fellowshipId) {
    if (
      authHasCapability(auth, 'fellowship:write', {
        kind: 'fellowship',
        id: target.fellowshipId,
        branchId: target.branchId,
      })
    ) {
      return;
    }
  }

  if (target.branchDepartmentId) {
    if (
      authHasCapability(auth, 'department:write', {
        kind: 'department',
        id: target.branchDepartmentId,
        branchId: target.branchId,
      })
    ) {
      return;
    }
  }

  throw new ForbiddenError(
    'You can only create outreach programmes for your own branch, fellowship or department',
  );
}

/**
 * Create a new outreach program
 * - Auto-sets branch_id for Pastor users
 * - Requires branch_id for Admin users
 * - Validates coordinator is active member from correct branch
 * - Detects case-insensitive duplicate program names
 */
export async function createProgram(
  db: Database,
  input: {
    programName: string;
    programDate: string;
    location: string;
    address?: string;
    city?: string;
    description?: string;
    coordinatorId?: string;
    branchId?: string;
    fellowshipId?: string | null;
    branchDepartmentId?: string | null;
    notes?: string;
    isOpenToAllBranches?: boolean;
  },
  auth: AuthContext,
) {
  // The programme's branch is the one asked for, or the caller's own when
  // they ask for none. It is never silently replaced. The old code assigned
  // `auth.branchId` to anyone holding any grant anywhere, platform admins
  // included, so an admin who picked a branch in the UI got their own home
  // branch written instead, and the ValidationError it guarded with could
  // never fire.
  const branchId = input.branchId ?? auth.branchId;
  if (!branchId) {
    throw new ValidationError('branchId is required');
  }

  await enforceProgramWrite(db, auth, {
    branchId,
    fellowshipId: input.fellowshipId,
    branchDepartmentId: input.branchDepartmentId,
  });

  // Church-wide visibility stays a platform-admin decision.
  const isOpenToAllBranches =
    auth.systemRole === 'admin' ? (input.isOpenToAllBranches ?? false) : false;

  // Check for case-insensitive duplicate program name
  const normalizedName = input.programName.toLowerCase().trim();
  const [existing] = await db
    .select({ id: outreachPrograms.id })
    .from(outreachPrograms)
    .where(
      and(
        sql`LOWER(TRIM(${outreachPrograms.programName})) = ${normalizedName}`,
        eq(outreachPrograms.branchId, branchId!),
      ),
    );

  if (existing) {
    throw new ConflictError('A program with this name already exists in this branch');
  }

  // Validate coordinator if provided
  let finalCoordinatorId = null;
  let finalCoordinatorName = null;

  if (input.coordinatorId) {
    if (input.coordinatorId === 'KHARIS') {
      // Special case for admin: use "Kharis" as coordinator name
      if (auth.systemRole !== 'admin') {
        throw new ForbiddenError('Only admin can set Kharis as coordinator');
      }
      finalCoordinatorName = 'Kharis';
    } else {
      // Regular member coordinator
      const [coordinator] = await db
        .select({ id: members.id, homeBranchId: members.homeBranchId, firstName: members.firstName, lastName: members.lastName })
        .from(members)
        .where(
          and(
            eq(members.id, input.coordinatorId),
            eq(members.isActive, true),
          ),
        );

      if (!coordinator) {
        throw new ValidationError('Coordinator not found or inactive');
      }

      if (coordinator.homeBranchId !== branchId) {
        throw new ValidationError('Coordinator must be from the same branch as the program');
      }

      finalCoordinatorId = coordinator.id;
    }
  }

  // Create program
  const [program] = await db
    .insert(outreachPrograms)
    .values({
      branchId: branchId!,
      programName: input.programName,
      programDate: input.programDate,
      location: input.location,
      address: input.address ?? null,
      city: input.city ?? null,
      description: input.description ?? null,
      coordinatorId: finalCoordinatorId,
      coordinatorName: finalCoordinatorName,
      createdBy: auth.memberId ?? null,
      fellowshipId: input.fellowshipId ?? null,
      branchDepartmentId: input.branchDepartmentId ?? null,
      notes: input.notes ?? null,
      totalSoulsReached: 0,
      isCompleted: false,
      isOpenToAllBranches,
    })
    .returning();

  return program;
}

/**
 * List outreach programs with pagination and filters
 * - Applies branch isolation for Pastor users
 * - Admin sees all branches
 * - Supports filtering by completion status, date range, coordinator
 * - Supports search by program name
 * - For members, includes their registration status (isRegistered field)
 * - For leaders/pastors/admin, includes participant count (participantCount field)
 */
export async function listPrograms(
  db: Database,
  auth: AuthContext,
  query: {
    page: number;
    limit: number;
    search?: string;
    branchId?: string;
    isCompleted?: boolean;
    coordinatorId?: string;
    startDate?: string;
    endDate?: string;
  },
) {
  const conditions: SQL[] = [];

  // The programmes you can see: your own branch, every branch you hold a
  // grant over, and anything a platform admin has flagged open to all
  // branches.
  //
  // The old condition sent every caller down its first arm — `effectiveRole
  // === 'member'` is true for everyone who is not a platform admin, and the
  // scope-less `branch:read` check is true for admins — so it pinned the read
  // to `auth.branchId` for everybody and left the `query.branchId` arm
  // unreachable. A Branch Data Admin granted over Chatham saw Bristol's
  // programmes and never Chatham's.
  const visible = branchIdsVisibleFor(auth, 'branch:read');
  if (visible !== 'all') {
    conditions.push(
      or(
        inArray(outreachPrograms.branchId, visible),
        eq(outreachPrograms.isOpenToAllBranches, true),
      )!,
    );
  }

  // A requested branch narrows what you can already see; it never widens it,
  // because the condition above still applies.
  if (query.branchId) {
    conditions.push(eq(outreachPrograms.branchId, query.branchId));
  }

  if (query.coordinatorId) {
    conditions.push(eq(outreachPrograms.coordinatorId, query.coordinatorId));
  }

  if (query.startDate) {
    conditions.push(sql`${outreachPrograms.programDate} >= ${query.startDate}`);
  }

  if (query.endDate) {
    conditions.push(sql`${outreachPrograms.programDate} <= ${query.endDate}`);
  }

  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(ilike(outreachPrograms.programName, term));
  }

  /**
   * Two condition sets, because the page asks two questions.
   *
   * `visibleConditions` is the set of programmes this caller can see, after
   * branch scope, search, coordinator and dates. The Active/Completed tally
   * is counted over that.
   *
   * `conditions` adds `isCompleted` and scopes the page and its total. The
   * tally must not honour `isCompleted`: it narrows the one dimension the
   * tally reports, so the tab you are not looking at would always read zero,
   * which is the exact number a tab count exists to contradict.
   */
  const visibleConditions = [...conditions];
  if (query.isCompleted !== undefined) {
    conditions.push(eq(outreachPrograms.isCompleted, query.isCompleted));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const visibleWhere = visibleConditions.length > 0 ? and(...visibleConditions) : undefined;
  const offset = (query.page - 1) * query.limit;

  const [rows, [total], statusRows] = await Promise.all([
    db
      .select({
        id: outreachPrograms.id,
        branchId: outreachPrograms.branchId,
        branchName: branches.branchName,
        programName: outreachPrograms.programName,
        programDate: outreachPrograms.programDate,
        location: outreachPrograms.location,
        address: outreachPrograms.address,
        city: outreachPrograms.city,
        description: outreachPrograms.description,
        coordinatorId: outreachPrograms.coordinatorId,
        coordinatorName: sql<string>`COALESCE(${outreachPrograms.coordinatorName}, CONCAT(${members.firstName}, ' ', ${members.lastName}))`,
        createdBy: outreachPrograms.createdBy,
        totalSoulsReached: outreachPrograms.totalSoulsReached,
        isCompleted: outreachPrograms.isCompleted,
        isOpenToAllBranches: outreachPrograms.isOpenToAllBranches,
        notes: outreachPrograms.notes,
        createdAt: outreachPrograms.createdAt,
        updatedAt: outreachPrograms.updatedAt,
      })
      .from(outreachPrograms)
      .leftJoin(branches, eq(outreachPrograms.branchId, branches.id))
      .leftJoin(members, eq(outreachPrograms.coordinatorId, members.id))
      .where(where)
      .limit(query.limit)
      .offset(offset)
      .orderBy(outreachPrograms.programDate),
    db
      .select({ count: count() })
      .from(outreachPrograms)
      .where(where),
    db
      .select({ isCompleted: outreachPrograms.isCompleted, value: count() })
      .from(outreachPrograms)
      .where(visibleWhere)
      .groupBy(outreachPrograms.isCompleted),
  ]);

  // Both sides present and zeroed first: a tab reading nothing because it
  // holds no programmes is indistinguishable from the tally having failed.
  const summary = { active: 0, completed: 0 };
  for (const row of statusRows as Array<{ isCompleted: boolean | null; value: number }>) {
    if (row.isCompleted) summary.completed = Number(row.value);
    else summary.active = Number(row.value);
  }

  // Fetch creator names for programs that have a createdBy value
  const creatorIds = [...new Set(rows.filter(r => r.createdBy).map(r => r.createdBy!))];
  let creatorNamesMap = new Map<string, { name: string; role: string }>();
  
  if (creatorIds.length > 0) {
    const creators = await db
      .select({
        id: members.id,
        name: sql<string>`CONCAT(${members.firstName}, ' ', ${members.lastName})`,
        systemRole: members.systemRole,
      })
      .from(members)
      .where(inArray(members.id, creatorIds));
    
    creatorNamesMap = new Map(creators.map(c => [c.id, { name: c.name, role: c.systemRole }]));
  }

  // Who sees "Created by ...": platform admins, and anyone holding branch
  // authority over the branch the programme belongs to. An ordinary member
  // sees the programme but not who created it (the user's decision,
  // 11/12/2026).
  //
  // The old test was `creator.role === 'leader' || creator.role === 'pastor'`
  // against `members.systemRole`, which is only ever 'admin' or 'member'. It
  // could never be true, so the effective behaviour was "platform admins
  // only" — the right answer by accident, reached through dead code, and
  // gated on a scope-less capability check besides.
  //
  // `creatorRole` is no longer returned. Its only consumer was the web page's
  // registration test (`creatorRole === 'admin'`), and registration no longer
  // depends on who created a programme: whoever calls the evangelism goes out
  // on it too.
  const rowsWithCreatorNames = rows.map((row) => {
    const creator = row.createdBy ? creatorNamesMap.get(row.createdBy) : undefined;
    const maySeeCreator =
      !!creator &&
      authHasCapability(auth, 'branch:read', { kind: 'branch', id: row.branchId });
    return { ...row, createdByName: maySeeCreator ? creator!.name : null };
  });

  // Two independent additions, where there used to be an either/or on a role
  // value that no longer varies:
  //
  //   isRegistered  for anyone who can register, which is everyone. Whoever
  //                 calls the evangelism goes out on it too, so nobody is
  //                 excluded from signing up (the user's decision,
  //                 11/12/2026).
  //   participantCount / totalMembers  leadership figures, present only for
  //                 the branches the caller actually holds a grant over.
  //
  // `effectiveRole === 'member'` was true for every caller who is not a
  // platform admin, so a Main Pastor got the member treatment and never saw a
  // worker count for their own branch, while the comment claiming "for
  // leaders/pastors/admin" had been wrong since systemRole collapsed to two
  // values.
  const programIds = rowsWithCreatorNames.map((r) => r.id);

  const leadershipBranchIds = branchIdsWithCapability(auth, 'branch:read');
  const leadsBranch = (branchId: string) =>
    leadershipBranchIds === 'all' || leadershipBranchIds.includes(branchId);

  const countableRows = rowsWithCreatorNames.filter((r) => leadsBranch(r.branchId));
  const countableIds = countableRows.map((r) => r.id);

  const registeredProgramIds = new Set<string>();
  if (auth.memberId && programIds.length > 0) {
    const registrations = await db
      .select({ outreachId: outreachParticipants.outreachId })
      .from(outreachParticipants)
      .where(
        and(
          eq(outreachParticipants.memberId, auth.memberId),
          inArray(outreachParticipants.outreachId, programIds),
        ),
      );
    for (const r of registrations) registeredProgramIds.add(r.outreachId);
  }

  const participantCounts = new Map<string, number>();
  const branchMemberTotals = new Map<string, number>();
  let allBranchMemberTotal = 0;

  if (countableIds.length > 0) {
    const counts = await db
      .select({ outreachId: outreachParticipants.outreachId, count: count() })
      .from(outreachParticipants)
      .where(inArray(outreachParticipants.outreachId, countableIds))
      .groupBy(outreachParticipants.outreachId);
    for (const c of counts) participantCounts.set(c.outreachId, c.count);

    const countableBranchIds = [...new Set(countableRows.map((r) => r.branchId))];
    const totals = await db
      .select({ branchId: members.homeBranchId, count: count() })
      .from(members)
      .where(and(inArray(members.homeBranchId, countableBranchIds), eq(members.isActive, true)))
      .groupBy(members.homeBranchId);
    for (const t of totals) branchMemberTotals.set(t.branchId, t.count);

    // An open-to-all programme is measured against the whole church, since
    // that is who may attend it.
    if (countableRows.some((r) => r.isOpenToAllBranches)) {
      const [all] = await db
        .select({ count: count() })
        .from(members)
        .where(eq(members.isActive, true));
      allBranchMemberTotal = all?.count ?? 0;
    }
  }

  const programsWithRegistration = rowsWithCreatorNames.map((program) => ({
    ...program,
    isRegistered: registeredProgramIds.has(program.id),
    participantCount: leadsBranch(program.branchId)
      ? (participantCounts.get(program.id) ?? 0)
      : undefined,
    totalMembers: leadsBranch(program.branchId)
      ? program.isOpenToAllBranches
        ? allBranchMemberTotal
        : (branchMemberTotals.get(program.branchId) ?? 0)
      : undefined,
  }));

  return {
    data: programsWithRegistration,
    meta: {
      page: query.page,
      limit: query.limit,
      total: total!.count,
      totalPages: Math.ceil(total!.count / query.limit),
    },
    summary,
  };
}

/**
 * Get a single outreach program with details
 * Includes souls, participants, and statistics
 */
export async function getProgram(
  db: Database,
  programId: string,
  auth: AuthContext,
) {

  const [program] = await db
    .select({
      id: outreachPrograms.id,
      branchId: outreachPrograms.branchId,
      branchName: branches.branchName,
      programName: outreachPrograms.programName,
      programDate: outreachPrograms.programDate,
      location: outreachPrograms.location,
      address: outreachPrograms.address,
      city: outreachPrograms.city,
      description: outreachPrograms.description,
      coordinatorId: outreachPrograms.coordinatorId,
      coordinatorName: sql<string>`COALESCE(${outreachPrograms.coordinatorName}, CONCAT(${members.firstName}, ' ', ${members.lastName}))`,
      createdBy: outreachPrograms.createdBy,
      isOpenToAllBranches: outreachPrograms.isOpenToAllBranches,
      totalSoulsReached: outreachPrograms.totalSoulsReached,
      isCompleted: outreachPrograms.isCompleted,
      notes: outreachPrograms.notes,
      createdAt: outreachPrograms.createdAt,
      updatedAt: outreachPrograms.updatedAt,
    })
    .from(outreachPrograms)
    .leftJoin(branches, eq(outreachPrograms.branchId, branches.id))
    .leftJoin(members, eq(outreachPrograms.coordinatorId, members.id))
    .where(eq(outreachPrograms.id, programId));

  if (!program) {
    throw new NotFoundError('Program not found');
  }

  // Reachable if the programme sits in a branch you can see, or it is open to
  // all branches. Deliberately the same set the list uses, so nothing can
  // appear in the list and then 403 when opened.
  const visible = branchIdsVisibleFor(auth, 'branch:read');
  if (visible !== 'all' && !visible.includes(program.branchId) && !program.isOpenToAllBranches) {
    throw new ForbiddenError('You can only access programs from your own branch');
  }

  // Fetch souls for this program
  const programSouls = await db
    .select({
      id: souls.id,
      firstName: souls.firstName,
      lastName: souls.lastName,
      phone: souls.phone,
      email: souls.email,
      status: souls.status,
      assignedMemberId: souls.assignedMemberId,
      createdAt: souls.createdAt,
    })
    .from(souls)
    .where(eq(souls.outreachId, programId))
    .orderBy(souls.createdAt);

  // Participants are listed for the branches the caller can see. On a
  // programme open to all branches that means the workers from your own and
  // your granted branches, not the whole church (the user's decision,
  // 11/12/2026). `statistics.totalWorkers` below is still the real total.
  //
  // The old condition applied to platform admins too, since the scope-less
  // `branch:read` check is true for them, so the comment above it promising
  // "for admin: show all participants" was false.
  const participantConditions = [eq(outreachParticipants.outreachId, programId)];

  if (visible !== 'all') {
    participantConditions.push(inArray(members.homeBranchId, visible));
  }
  
  const programParticipants = await db
    .select({
      memberId: outreachParticipants.memberId,
      memberName: sql<string>`CONCAT(${members.firstName}, ' ', ${members.lastName})`,
      branchId: members.homeBranchId,
      branchName: branches.branchName,
      role: outreachParticipants.role,
      notes: outreachParticipants.notes,
      createdAt: outreachParticipants.createdAt,
    })
    .from(outreachParticipants)
    .leftJoin(members, eq(outreachParticipants.memberId, members.id))
    .leftJoin(branches, eq(members.homeBranchId, branches.id))
    .where(and(...participantConditions))
    .orderBy(outreachParticipants.createdAt);

  // Calculate statistics
  const soulsByStatus: Record<string, number> = {};
  programSouls.forEach((soul) => {
    soulsByStatus[soul.status] = (soulsByStatus[soul.status] || 0) + 1;
  });

  const convertedCount = soulsByStatus['Converted'] || 0;
  // The real number of workers on the programme, which is not the length of
  // the list above once that list is filtered to the branches the caller can
  // see. A figure labelled total must not quietly mean "total in your
  // branch".
  const [participantTotal] = await db
    .select({ count: count() })
    .from(outreachParticipants)
    .where(eq(outreachParticipants.outreachId, programId));

  const conversionRate = programSouls.length > 0 
    ? Math.round((convertedCount / programSouls.length) * 100) 
    : 0;

  return {
    ...program,
    souls: programSouls,
    participants: programParticipants,
    statistics: {
      totalWorkers: participantTotal?.count ?? 0,
      totalSouls: programSouls.length,
      soulsByStatus,
      conversionRate,
    },
  };
}

/**
 * Update an outreach program
 */
export async function updateProgram(
  db: Database,
  programId: string,
  input: Record<string, unknown>,
  auth: AuthContext,
) {
  const program = await getProgram(db, programId, auth);

  const target: ProgramTarget = {
    branchId: program.branchId,
    fellowshipId: input.fellowshipId as string | null | undefined,
    branchDepartmentId: input.branchDepartmentId as string | null | undefined,
  };

  // Who may change it: the people who could have created it in this branch,
  // plus the programme's own coordinator. The attribution is validated either
  // way, so a coordinator cannot re-point their programme at another branch's
  // fellowship.
  //
  // `canUpdate` used to accept any grant held anywhere, so a fellowship
  // leader in Bristol could rename, re-date or close a Chatham programme.
  const isCoordinator = !!auth.memberId && program.coordinatorId === auth.memberId;
  if (isCoordinator) {
    await validateProgramAttribution(db, target);
  } else {
    await enforceProgramWrite(db, auth, target);
  }

  // Church-wide visibility stays a platform-admin decision, as it is on
  // create. The update schema accepted `isOpenToAllBranches` from anybody, so
  // whoever could edit one programme could publish it to every branch.
  const writable: Record<string, unknown> = { ...input };
  if (auth.systemRole !== 'admin') {
    delete writable.isOpenToAllBranches;
  }

  const [updated] = await db
    .update(outreachPrograms)
    .set({ ...writable, updatedAt: sql`NOW()` })
    .where(eq(outreachPrograms.id, programId))
    .returning();

  return updated;
}

/**
 * Register a worker for an outreach program
 * - Members can self-register
 * - Pastors/Leaders/Admin can register others
 */
export async function registerWorker(
  db: Database,
  programId: string,
  input: { memberId: string; role?: string; notes?: string },
  auth: AuthContext,
) {
  // Verify program exists and user has access
  const program = await getProgram(db, programId, auth);

  // Verify member exists and is active
  const [member] = await db
    .select({ id: members.id, homeBranchId: members.homeBranchId })
    .from(members)
    .where(and(eq(members.id, input.memberId), eq(members.isActive, true)));

  if (!member) {
    throw new ValidationError('Member not found or inactive');
  }

  // Signing yourself up needs nothing beyond being able to see the
  // programme. Whoever calls the evangelism goes out on it too, creator and
  // coordinator included (the user's decision, 11/12/2026).
  //
  // Signing somebody else up writes to their branch's roster, so it needs
  // branch authority there. The old test was `effectiveRole === 'member'`,
  // true for everyone who is not a platform admin, so a Main Pastor could not
  // sign up one of their own workers while any platform admin could sign up
  // anybody in the church.
  if (input.memberId !== auth.memberId) {
    if (!authHasCapability(auth, 'branch:write', { kind: 'branch', id: member.homeBranchId })) {
      throw new ForbiddenError('You can only register yourself for outreach programs');
    }
  }

  // A programme open to all branches takes workers from every branch: that is
  // what the flag is for. The old check applied to those too, so nobody
  // outside the host branch could ever register for a church-wide programme.
  if (!program.isOpenToAllBranches && member.homeBranchId !== program.branchId) {
    throw new ValidationError('You can only register for programs in your branch');
  }

  try {
    const [participant] = await db
      .insert(outreachParticipants)
      .values({
        outreachId: programId,
        memberId: input.memberId,
        role: input.role ?? null,
        notes: input.notes ?? null,
      })
      .returning();

    return participant;
  } catch (err) {
    // Handle duplicate registration
    if (err && typeof err === 'object' && 'code' in err && err.code === '23505') {
      throw new ConflictError('You are already registered for this program');
    }
    throw err;
  }
}
