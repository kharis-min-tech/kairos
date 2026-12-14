import { and, eq, inArray, or, sql, asc, count } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { members, newBelieverEnrollments } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { ForbiddenError, NotFoundError } from '@kairos/utils';
import { parseDateInput } from '@kairos/core';
import { branchIdsWithCapability } from '../lib/grants';
import { setMembershipClassCompleted } from '../members/service';
import type {
  BackfillCandidatesQuery,
  BackfillMatchInput,
  BackfillRecordInput,
} from './schemas';

/**
 * The onboarding backfill. See schemas.ts for why this module exists and why
 * it is not the ongoing path.
 */

/**
 * One branch at a time, always, and only a branch the caller was granted.
 *
 * Deliberately not `enforceBranchScope`'s shape: the target branch is required
 * here, never inferred from `auth.branchId`. A grant is effective only where it
 * was granted, so a Chatham grant held by someone whose home branch is Bristol
 * must not let them backfill Bristol by omitting the parameter.
 */
function enforceBackfillBranch(auth: AuthContext, branchId: string) {
  const writable = branchIdsWithCapability(auth, 'branch:write');
  if (writable === 'all') return;
  if (!writable.includes(branchId)) {
    throw new ForbiddenError('You cannot record past completions for this branch');
  }
}

/**
 * The "does this person already have the record?" expression, per class.
 *
 * Membership reads the FLAG, not the timestamp beside it. A member the backfill
 * already recorded without a date has the flag and no date, and keying this off
 * the timestamp would offer them up for a second recording every time the tool
 * is opened.
 */
function alreadyRecordedExpr(klass: BackfillRecordInput['class']) {
  if (klass === 'membership') {
    return sql<boolean>`${members.membershipClassCompleted}`;
  }
  return sql<boolean>`EXISTS (
    SELECT 1 FROM ${newBelieverEnrollments} nbe
     WHERE nbe.member_id = ${members.id}
       AND nbe.stage IN ('completed', 'integrated')
  )`;
}

/**
 * The tick-list. Paginated rather than capped: a branch loading its history is
 * precisely the caller with more members than fit on a page, and a silent cap
 * would hide the people the tool exists to find.
 *
 * Already-recorded people are RETURNED rather than filtered out, with the flag
 * set. The admin needs to see that Esther is done, not wonder whether she is
 * missing — a list that silently omits her reads as an incomplete directory.
 */
export async function listBackfillCandidates(
  db: Database,
  auth: AuthContext,
  query: BackfillCandidatesQuery,
) {
  enforceBackfillBranch(auth, query.branchId);

  const conditions = [
    eq(members.homeBranchId, query.branchId),
    eq(members.isActive, true),
  ];
  if (query.search) {
    const term = `%${query.search.toLowerCase()}%`;
    conditions.push(
      or(
        sql`LOWER(${members.firstName}) LIKE ${term}`,
        sql`LOWER(${members.lastName}) LIKE ${term}`,
        sql`LOWER(${members.email}) LIKE ${term}`,
      )!,
    );
  }

  const where = and(...conditions);

  const rows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      email: members.email,
      // Both classes on every row, so the UI can show what someone already has
      // in the other column without a second request. The two records are
      // independent and the admin has to be able to see that.
      membershipCompleted: members.membershipClassCompleted,
      membershipCompletedAt: members.membershipClassCompletedAt,
      newBelieversCompleted: sql<boolean>`EXISTS (
        SELECT 1 FROM ${newBelieverEnrollments} nbe
         WHERE nbe.member_id = ${members.id}
           AND nbe.stage IN ('completed', 'integrated')
      )`,
      newBelieversCompletedAt: sql<Date | null>`(
        SELECT nbe.completed_at FROM ${newBelieverEnrollments} nbe
         WHERE nbe.member_id = ${members.id}
           AND nbe.stage IN ('completed', 'integrated')
         ORDER BY nbe.completed_at DESC NULLS LAST
         LIMIT 1
      )`,
      alreadyRecorded: alreadyRecordedExpr(query.class),
    })
    .from(members)
    .where(where)
    .orderBy(asc(members.lastName), asc(members.firstName))
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);

  const [totals] = await db
    .select({ value: count() })
    .from(members)
    .where(where);

  return {
    items: rows,
    total: Number(totals?.value ?? 0),
    page: query.page,
    limit: query.limit,
  };
}

type MatchCandidate = {
  memberId: string;
  name: string;
  email: string | null;
  alreadyRecorded: boolean;
};

/**
 * The paste shortcut: turn pasted names and emails into ticks.
 *
 * Four outcomes, never three. The fourth, `ambiguous`, is the one that matters:
 * two members of the same branch can share a name, and a tool that picks one
 * silently attaches a church record to the wrong person. The caller is asked.
 */
export async function matchBackfillLines(
  db: Database,
  auth: AuthContext,
  input: BackfillMatchInput,
) {
  enforceBackfillBranch(auth, input.branchId);

  const rows = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      email: members.email,
      alreadyRecorded: alreadyRecordedExpr(input.class),
    })
    .from(members)
    .where(and(eq(members.homeBranchId, input.branchId), eq(members.isActive, true)));

  const byName = new Map<string, MatchCandidate[]>();
  const byEmail = new Map<string, MatchCandidate>();
  for (const r of rows) {
    const candidate: MatchCandidate = {
      memberId: r.id,
      name: `${r.firstName} ${r.lastName}`,
      email: r.email ?? null,
      alreadyRecorded: Boolean(r.alreadyRecorded),
    };
    const nameKey = `${r.firstName} ${r.lastName}`.trim().toLowerCase();
    const bucket = byName.get(nameKey);
    if (bucket) bucket.push(candidate);
    else byName.set(nameKey, [candidate]);
    if (r.email) byEmail.set(r.email.trim().toLowerCase(), candidate);
  }

  const matched: MatchCandidate[] = [];
  const alreadyRecorded: MatchCandidate[] = [];
  const notFound: string[] = [];
  const ambiguous: Array<{ line: string; candidates: MatchCandidate[] }> = [];
  const seen = new Set<string>();

  for (const raw of input.lines) {
    const line = raw.trim();
    if (!line) continue;
    const key = line.toLowerCase();

    // Email first. It is unique per active member, so it is the only key that
    // cannot be ambiguous, and a branch pasting from a mail merge has emails.
    const byMail = byEmail.get(key);
    const bucket = byMail ? [byMail] : (byName.get(key) ?? []);

    if (bucket.length === 0) {
      notFound.push(line);
      continue;
    }
    if (bucket.length > 1) {
      ambiguous.push({ line, candidates: bucket });
      continue;
    }
    const hit = bucket[0]!;
    // A line pasted twice is one tick, not two. Dedupe on the member rather
    // than the line so "Grace Mensah" and her email both resolving to Grace
    // do not double up either.
    if (seen.has(hit.memberId)) continue;
    seen.add(hit.memberId);
    if (hit.alreadyRecorded) alreadyRecorded.push(hit);
    else matched.push(hit);
  }

  return { matched, alreadyRecorded, notFound, ambiguous };
}

/**
 * Write the completions.
 *
 * Membership goes through `setMembershipClassCompleted`, the single
 * certification path, which keeps `memberType` in lockstep and fires the
 * confirmation notification. This module must never write `members` itself:
 * a second write path is how the two columns drift.
 *
 * New Believers is written here, because completing a historical enrollment is
 * not the same operation as advancing a live one: `createEnrollmentInternal`
 * refuses to enrol a current teacher or mentor, which is right for a live
 * student and wrong for a record of something that already happened years ago.
 */
export async function recordBackfill(
  db: Database,
  auth: AuthContext,
  input: BackfillRecordInput,
) {
  enforceBackfillBranch(auth, input.branchId);

  // `parseDateInput` reads a bare YYYY-MM-DD as a LOCAL date, so a UK-entered
  // 09/03/2024 cannot land on the 8th in a UTC-behind timezone.
  const completedAt = input.completedAt ? parseDateInput(input.completedAt) : null;
  if (input.completedAt && !completedAt) {
    throw new NotFoundError('Completion date could not be read');
  }

  // Only members of the target branch, and only active ones. The branch filter
  // is on the query rather than checked afterwards so a member id from another
  // branch simply does not come back.
  const rows = await db
    .select({
      id: members.id,
      membershipClassCompleted: members.membershipClassCompleted,
    })
    .from(members)
    .where(
      and(
        inArray(members.id, input.memberIds),
        eq(members.homeBranchId, input.branchId),
        eq(members.isActive, true),
      ),
    );

  const found = new Set(rows.map((r) => r.id));
  const unknown = input.memberIds.filter((id) => !found.has(id));

  const skipped: string[] = [];
  let recorded = 0;

  if (input.class === 'membership') {
    for (const row of rows) {
      // Already certified: leave the existing record alone. Re-stamping would
      // overwrite a real date with a guessed one, and the backfill is the
      // caller most likely to be guessing.
      if (row.membershipClassCompleted) {
        skipped.push(row.id);
        continue;
      }
      await setMembershipClassCompleted(
        db,
        row.id,
        { completed: true, completedAt },
        auth,
      );
      recorded += 1;
    }
    return { recorded, skipped, unknown };
  }

  const existing = await db
    .select({
      id: newBelieverEnrollments.id,
      memberId: newBelieverEnrollments.memberId,
      stage: newBelieverEnrollments.stage,
      completedAt: newBelieverEnrollments.completedAt,
    })
    .from(newBelieverEnrollments)
    .where(
      and(
        inArray(newBelieverEnrollments.memberId, Array.from(found)),
        eq(newBelieverEnrollments.branchId, input.branchId),
      ),
    );

  const byMember = new Map(existing.map((e) => [e.memberId, e]));

  for (const row of rows) {
    const enrollment = byMember.get(row.id);

    if (enrollment && (enrollment.stage === 'completed' || enrollment.stage === 'integrated')) {
      skipped.push(row.id);
      continue;
    }

    if (enrollment) {
      // Complete the enrollment they already have, whatever stage it stalled
      // at. Opening a second one would leave the branch with two histories for
      // one person and trip the partial unique index on active enrollments.
      await db
        .update(newBelieverEnrollments)
        .set({
          stage: 'completed',
          completedAt,
          updatedAt: sql`NOW()`,
        })
        .where(eq(newBelieverEnrollments.id, enrollment.id));
    } else {
      // Nobody ever enrolled them in Kairos, which is the normal case for a
      // branch loading its history. `stage` is the signal and `completedAt`
      // has always been nullable, so "completed, date unknown" needs no
      // schema change on this side.
      await db
        .insert(newBelieverEnrollments)
        .values({
          memberId: row.id,
          branchId: input.branchId,
          stage: 'completed',
          completedAt,
          notes: 'Recorded by the onboarding backfill. No session history.',
        });
    }
    recorded += 1;
  }

  return { recorded, skipped, unknown };
}
