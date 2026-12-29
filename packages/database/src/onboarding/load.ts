import { and, eq, sql } from 'drizzle-orm';
import { hashPassword, randomTokenHex } from '@kairos/utils';
import type { Database } from '../index';
import {
  branches,
  branchDepartments,
  branchLeadership,
  departmentMembers,
  departments,
  fellowshipMembers,
  fellowships,
  memberRoles,
  members,
  regions,
  roles,
} from '../schema';
import type { Row } from './csv';
import { normaliseEmail } from './validate';
import type { FellowshipData, LeadershipData, Reference } from './types';

export class LoadError extends Error {}
class DryRunRollback extends Error {}

export interface LoadReport {
  created: Record<string, number>;
  updated: Record<string, number>;
  warnings: string[];
}

export interface LoadOptions {
  dryRun: boolean;
  /** Overridable for tests; defaults to now. */
  now?: Date;
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

interface Session {
  tx: Tx;
  ref: Reference;
  report: LoadReport;
  bump: (bucket: 'created' | 'updated', table: string) => void;
  now: Date;
  today: string;
  roleIds: Map<string, string>;
  memberIds: Map<string, string>; // email -> member id
}

const blank = (v: string | undefined): string | null => (v && v.trim() !== '' ? v.trim() : null);

function scheduleText(day: string | null, time: string | null): string | null {
  if (!day) return null;
  if (!time) return `Every ${day}`;
  const [h, m] = time.split(':').map(Number) as [number, number];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `Every ${day}, ${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Runs `body` in one transaction; a dry run rolls it back at the end. */
async function runLoad(
  db: Database,
  ref: Reference,
  opts: LoadOptions,
  body: (s: Session) => Promise<void>,
): Promise<LoadReport> {
  const report: LoadReport = { created: {}, updated: {}, warnings: [] };
  const bump = (bucket: 'created' | 'updated', table: string) => {
    report[bucket][table] = (report[bucket][table] ?? 0) + 1;
  };
  const now = opts.now ?? new Date();

  try {
    await db.transaction(async (tx) => {
      const session: Session = {
        tx,
        ref,
        report,
        bump,
        now,
        today: now.toISOString().slice(0, 10),
        roleIds: new Map(),
        memberIds: new Map(),
      };
      await seedAuthorityRoles(session);
      await body(session);
      if (opts.dryRun) throw new DryRunRollback();
    });
  } catch (err) {
    if (!(err instanceof DryRunRollback)) throw err;
  }
  return report;
}

async function seedAuthorityRoles({ tx, ref, roleIds, bump }: Session) {
  for (const r of ref.authorityRoles) {
    const [existing] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.roleName, r.roleName));
    if (existing) {
      roleIds.set(r.roleName, existing.id);
    } else {
      const [row] = await tx
        .insert(roles)
        .values({ roleName: r.roleName, description: r.description })
        .returning({ id: roles.id });
      roleIds.set(r.roleName, row!.id);
      bump('created', 'roles');
    }
  }
}

async function seedRegions({ tx, ref, bump }: Session): Promise<Map<string, string>> {
  const regionIds = new Map<string, string>();
  for (const [name, country] of ref.regions) {
    const [existing] = await tx.select({ id: regions.id }).from(regions).where(eq(regions.regionName, name));
    if (existing) {
      regionIds.set(name, existing.id);
    } else {
      const [row] = await tx.insert(regions).values({ regionName: name, country }).returning({ id: regions.id });
      regionIds.set(name, row!.id);
      bump('created', 'regions');
    }
  }
  return regionIds;
}

async function seedDepartments({ tx, ref, bump }: Session): Promise<Map<string, string>> {
  const departmentIds = new Map<string, string>();
  for (const d of ref.departments) {
    const [existing] = await tx
      .select({ id: departments.id, description: departments.description })
      .from(departments)
      .where(eq(departments.departmentName, d.name));
    if (existing) {
      departmentIds.set(d.name, existing.id);
      if (!existing.description && d.description) {
        await tx.update(departments).set({ description: d.description, updatedAt: new Date() }).where(eq(departments.id, existing.id));
        bump('updated', 'departments');
      }
    } else {
      const [row] = await tx
        .insert(departments)
        .values({ departmentName: d.name, description: d.description || null })
        .returning({ id: departments.id });
      departmentIds.set(d.name, row!.id);
      bump('created', 'departments');
    }
  }
  return departmentIds;
}

/** Creates or fills in the people on a sheet. Existing people are matched by email and only blanks are filled. */
async function loadPeople(s: Session, label: string, branchId: string, people: Row[]) {
  const { tx, report, bump, now, memberIds } = s;
  for (const p of people) {
    const email = normaliseEmail(p.v['email']!);
    const [existing] = await tx
      .select()
      .from(members)
      .where(sql`lower(${members.email}) = ${email}`);

    const phone = blank(p.v['phone']);
    let phoneToUse = phone;
    if (phone) {
      const [clash] = await tx
        .select({ email: members.email })
        .from(members)
        .where(and(eq(members.phone, phone), eq(members.isActive, true)));
      if (clash && clash.email.toLowerCase() !== email) {
        report.warnings.push(`${label} people row ${p.line}: phone ${phone} already belongs to ${clash.email}; phone not loaded for ${email}`);
        phoneToUse = null;
      }
    }

    const person = {
      middleName: blank(p.v['middle_name']),
      honorific: blank(p.v['honorific']),
      gender: blank(p.v['gender']),
      phone: phoneToUse,
      dateOfBirth: blank(p.v['date_of_birth']),
    };

    if (existing) {
      memberIds.set(email, existing.id);
      const fill: Record<string, string> = {};
      for (const [k, v] of Object.entries(person)) {
        if (v !== null && (existing as Record<string, unknown>)[k] == null) fill[k] = v;
      }
      if (Object.keys(fill).length > 0) {
        await tx.update(members).set({ ...fill, updatedAt: new Date() }).where(eq(members.id, existing.id));
        bump('updated', 'members');
      }
      if (existing.homeBranchId !== branchId) {
        report.warnings.push(`${label} people row ${p.line}: ${email} already exists with a different home branch; home branch not changed`);
      }
    } else {
      // Nobody knows this random secret, so the account cannot be used
      // until the person sets a password through "Forgot password".
      const passwordHash = await hashPassword(randomTokenHex(24));
      const [created] = await tx
        .insert(members)
        .values({
          firstName: p.v['first_name']!,
          lastName: p.v['last_name']!,
          email,
          ...person,
          homeBranchId: branchId,
          passwordHash,
          emailVerified: true,
          approvalStatus: 'approved',
          memberType: 'member',
          membershipClassCompletedAt: now,
          mustChangePassword: true,
        })
        .returning({ id: members.id });
      memberIds.set(email, created!.id);
      bump('created', 'members');
    }
  }
}

async function memberId(s: Session, rawEmail: string, where: string, hint: string): Promise<string> {
  const email = normaliseEmail(rawEmail);
  const cached = s.memberIds.get(email);
  if (cached) return cached;
  const [found] = await s.tx.select({ id: members.id }).from(members).where(sql`lower(${members.email}) = ${email}`);
  if (!found) throw new LoadError(`${where}: ${email} is not in the database. ${hint}`);
  s.memberIds.set(email, found.id);
  return found.id;
}

async function ensureGrant(
  s: Session,
  mId: string,
  roleName: string,
  branchId: string,
  scopeKind: 'branch' | 'fellowship' | 'department',
  scopeId: string,
) {
  const rId = s.roleIds.get(roleName);
  if (!rId) throw new LoadError(`Role "${roleName}" is not defined in reference/authority_roles.csv`);
  const [existing] = await s.tx
    .select({ id: memberRoles.id })
    .from(memberRoles)
    .where(
      and(
        eq(memberRoles.memberId, mId),
        eq(memberRoles.roleId, rId),
        eq(memberRoles.scopeKind, scopeKind),
        eq(memberRoles.scopeId, scopeId),
        eq(memberRoles.isActive, true),
      ),
    );
  if (existing) return;
  await s.tx.insert(memberRoles).values({ memberId: mId, roleId: rId, branchId, scopeKind, scopeId });
  s.bump('created', 'member_roles');
}

/**
 * Loads the leadership sheets: reference data, branches, people, branch
 * leadership, branch-level app access and departments.
 */
export async function loadLeadership(
  db: Database,
  ref: Reference,
  data: LeadershipData[],
  opts: LoadOptions,
): Promise<LoadReport> {
  return runLoad(db, ref, opts, async (s) => {
    const { tx, report, bump, today } = s;
    const regionIds = await seedRegions(s);
    const departmentIds = await seedDepartments(s);
    const branchIds = new Map<string, string>(); // slug -> branch id

    // Pass A: branches and people (all branches first, so cross-branch
    // leader references always resolve)
    for (const b of data) {
      const row = b.branch[0];
      if (!row) throw new LoadError(`Branch "${b.slug}" has no branch row`);
      const name = row.v['branch_name']!;
      const regionId = regionIds.get(row.v['region_name']!);
      if (!regionId) throw new LoadError(`Unknown region "${row.v['region_name']}" for branch ${name}`);

      const fields = {
        branchType: row.v['branch_type']!,
        address: blank(row.v['address']),
        city: blank(row.v['city']),
        postalCode: blank(row.v['postal_code']),
        phone: blank(row.v['phone']),
        email: blank(row.v['email']),
        establishedDate: blank(row.v['established_date']),
      };

      const [existing] = await tx
        .select()
        .from(branches)
        .where(and(eq(branches.branchName, name), eq(branches.regionId, regionId)));

      if (existing) {
        branchIds.set(b.slug, existing.id);
        const fill: Record<string, string> = {};
        for (const [k, v] of Object.entries(fields)) {
          if (k !== 'branchType' && v !== null && (existing as Record<string, unknown>)[k] == null) fill[k] = v;
        }
        if (Object.keys(fill).length > 0) {
          await tx.update(branches).set({ ...fill, updatedAt: new Date() }).where(eq(branches.id, existing.id));
          bump('updated', 'branches');
        }
      } else {
        const [created] = await tx
          .insert(branches)
          .values({ branchName: name, regionId, ...fields })
          .returning({ id: branches.id });
        branchIds.set(b.slug, created!.id);
        bump('created', 'branches');
      }
    }

    for (const b of data) await loadPeople(s, b.slug, branchIds.get(b.slug)!, b.people);

    const needsLoaded = 'Load the branch that lists them first.';

    // Pass B: leadership and branch-level app access
    for (const b of data) {
      const branchId = branchIds.get(b.slug)!;
      for (const l of b.leadership) {
        const where = `${b.slug} leadership row ${l.line}`;
        const mId = await memberId(s, l.v['email']!, where, needsLoaded);
        const role = blank(l.v['leadership_role']);
        const access = blank(l.v['app_access']);

        if (role) {
          const [current] = await tx
            .select({ memberId: branchLeadership.memberId })
            .from(branchLeadership)
            .where(and(eq(branchLeadership.branchId, branchId), eq(branchLeadership.role, role), eq(branchLeadership.isCurrent, true)));
          if (current && current.memberId === mId) {
            // already loaded
          } else if (current && role === 'Main Pastor') {
            throw new LoadError(`${where}: branch ${b.slug} already has a different current Main Pastor`);
          } else {
            const [dup] = await tx
              .select({ id: branchLeadership.id })
              .from(branchLeadership)
              .where(and(eq(branchLeadership.branchId, branchId), eq(branchLeadership.memberId, mId), eq(branchLeadership.role, role), eq(branchLeadership.isCurrent, true)));
            if (!dup) {
              await tx.insert(branchLeadership).values({
                branchId,
                memberId: mId,
                role,
                startDate: blank(l.v['start_date']) ?? today,
              });
              bump('created', 'branch_leadership');
            }
          }
        }

        const dbRole = access ? s.ref.appAccess.get(access) : '';
        if (dbRole) await ensureGrant(s, mId, dbRole, branchId, 'branch', branchId);
      }
    }

    // Pass C: departments
    const ensureDepartmentMember = async (branchDepartmentId: string, mId: string) => {
      const [existing] = await tx
        .select({ id: departmentMembers.id })
        .from(departmentMembers)
        .where(and(eq(departmentMembers.branchDepartmentId, branchDepartmentId), eq(departmentMembers.memberId, mId), eq(departmentMembers.isActive, true)));
      if (existing) return;
      await tx.insert(departmentMembers).values({ branchDepartmentId, memberId: mId });
      bump('created', 'department_members');
    };

    for (const b of data) {
      const branchId = branchIds.get(b.slug)!;
      for (const g of b.departments) {
        const where = `${b.slug} departments row ${g.line}`;
        const name = g.v['department_name']!;
        const departmentId = departmentIds.get(name);
        if (!departmentId) throw new LoadError(`${where}: department "${name}" is not in reference/departments.csv`);
        const leadId = blank(g.v['lead_email']) ? await memberId(s, g.v['lead_email']!, where, needsLoaded) : null;
        const deputyId = blank(g.v['deputy_email']) ? await memberId(s, g.v['deputy_email']!, where, needsLoaded) : null;

        const [existing] = await tx
          .select()
          .from(branchDepartments)
          .where(and(eq(branchDepartments.branchId, branchId), eq(branchDepartments.departmentId, departmentId), eq(branchDepartments.isActive, true)));

        let bdId: string;
        let lead = leadId;
        let deputy = deputyId;

        if (existing) {
          bdId = existing.id;
          if (leadId && existing.leadMemberId && existing.leadMemberId !== leadId) {
            report.warnings.push(`${where}: department "${name}" already has a different lead; not changed`);
          }
          if (deputyId && existing.deputyMemberId && existing.deputyMemberId !== deputyId) {
            report.warnings.push(`${where}: department "${name}" already has a different deputy; not changed`);
          }
          lead = existing.leadMemberId ?? leadId;
          deputy = existing.deputyMemberId ?? deputyId;
          const patch: Record<string, unknown> = {};
          if (!existing.leadMemberId && leadId) patch['leadMemberId'] = leadId;
          if (!existing.deputyMemberId && deputyId) patch['deputyMemberId'] = deputyId;
          if (Object.keys(patch).length > 0) {
            await tx.update(branchDepartments).set({ ...patch, updatedAt: new Date() }).where(eq(branchDepartments.id, existing.id));
            bump('updated', 'branch_departments');
          }
        } else {
          const [created] = await tx
            .insert(branchDepartments)
            .values({
              branchId,
              departmentId,
              leadMemberId: leadId,
              deputyMemberId: deputyId,
              description: blank(g.v['description']),
              startDate: today,
            })
            .returning({ id: branchDepartments.id });
          bdId = created!.id;
          bump('created', 'branch_departments');
        }

        // Same write-through as the API: lead and deputy both join, both hold a scoped grant.
        if (lead) await ensureDepartmentMember(bdId, lead);
        if (deputy) await ensureDepartmentMember(bdId, deputy);
        if (lead) await ensureGrant(s, lead, 'Department Lead', branchId, 'department', bdId);
        if (deputy) await ensureGrant(s, deputy, 'Department Deputy', branchId, 'department', bdId);
      }
    }
  });
}

/**
 * Loads the fellowship sheets: the people on them and the fellowships with
 * their leaders. The branch must already exist (load its leadership sheet
 * first); nothing else is created.
 */
export async function loadFellowships(
  db: Database,
  ref: Reference,
  data: FellowshipData[],
  opts: LoadOptions,
): Promise<LoadReport> {
  return runLoad(db, ref, opts, async (s) => {
    const { tx, report, bump } = s;
    const branchIds = new Map<string, string>(); // slug -> branch id

    for (const b of data) {
      const name = b.branch[0]?.v['branch_name'];
      if (!name) throw new LoadError(`Branch "${b.slug}" has no branch row`);
      const found = await tx.select({ id: branches.id }).from(branches).where(eq(branches.branchName, name));
      if (found.length === 0) {
        throw new LoadError(`${b.slug}: branch "${name}" is not in the database yet. Load its leadership sheet first (npm run onboard:load).`);
      }
      if (found.length > 1) {
        throw new LoadError(`${b.slug}: more than one branch is called "${name}" (different regions); cannot tell which one is meant.`);
      }
      branchIds.set(b.slug, found[0]!.id);
    }

    for (const b of data) await loadPeople(s, b.slug, branchIds.get(b.slug)!, b.people);

    const needsLoaded = 'List them on this sheet\'s People tab, or load the sheet that lists them first.';

    const ensureFellowshipMember = async (fellowshipId: string, mId: string) => {
      const [existing] = await tx
        .select({ id: fellowshipMembers.id })
        .from(fellowshipMembers)
        .where(and(eq(fellowshipMembers.fellowshipId, fellowshipId), eq(fellowshipMembers.memberId, mId), eq(fellowshipMembers.isActive, true)));
      if (existing) return;
      await tx.insert(fellowshipMembers).values({ fellowshipId, memberId: mId });
      bump('created', 'fellowship_members');
    };

    for (const b of data) {
      const branchId = branchIds.get(b.slug)!;

      for (const g of b.fellowships) {
        const where = `${b.slug} fellowships row ${g.line}`;
        const name = g.v['fellowship_name']!;
        const leaderId = blank(g.v['leader_email']) ? await memberId(s, g.v['leader_email']!, where, needsLoaded) : null;
        const coLeaderId = blank(g.v['co_leader_email']) ? await memberId(s, g.v['co_leader_email']!, where, needsLoaded) : null;
        const day = blank(g.v['meeting_day']);
        const time = blank(g.v['meeting_time']);

        const [existing] = await tx
          .select()
          .from(fellowships)
          .where(and(eq(fellowships.fellowshipName, name), eq(fellowships.branchId, branchId)));

        let fellowshipId: string;
        let effectiveLeader = leaderId;
        let effectiveCoLeader = coLeaderId;

        if (existing) {
          fellowshipId = existing.id;
          if (leaderId && existing.leaderId && existing.leaderId !== leaderId) {
            report.warnings.push(`${where}: fellowship "${name}" already has a different leader; not changed`);
          }
          if (coLeaderId && existing.coLeaderId && existing.coLeaderId !== coLeaderId) {
            report.warnings.push(`${where}: fellowship "${name}" already has a different co-leader; not changed`);
          }
          effectiveLeader = existing.leaderId ?? leaderId;
          effectiveCoLeader = existing.coLeaderId ?? coLeaderId;
          const patch: Record<string, unknown> = {};
          if (!existing.leaderId && leaderId) patch['leaderId'] = leaderId;
          if (!existing.coLeaderId && coLeaderId) patch['coLeaderId'] = coLeaderId;
          if (!existing.meetingDay && day) patch['meetingDay'] = day;
          if (!existing.meetingTime && time) patch['meetingTime'] = time;
          if (!existing.meetingSchedule && scheduleText(day, time)) patch['meetingSchedule'] = scheduleText(day, time);
          if (!existing.description && blank(g.v['description'])) patch['description'] = blank(g.v['description']);
          if (Object.keys(patch).length > 0) {
            await tx.update(fellowships).set({ ...patch, updatedAt: new Date() }).where(eq(fellowships.id, existing.id));
            bump('updated', 'fellowships');
          }
        } else {
          const [created] = await tx
            .insert(fellowships)
            .values({
              fellowshipName: name,
              branchId,
              fellowshipType: g.v['fellowship_type']!,
              description: blank(g.v['description']),
              leaderId,
              coLeaderId,
              meetingDay: day,
              meetingTime: time,
              meetingSchedule: scheduleText(day, time),
            })
            .returning({ id: fellowships.id });
          fellowshipId = created!.id;
          bump('created', 'fellowships');
        }

        // Same write-through as the API: the leader auto-joins; leader and co-leader hold the grant.
        if (effectiveLeader) await ensureFellowshipMember(fellowshipId, effectiveLeader);
        for (const m of [effectiveLeader, effectiveCoLeader]) {
          if (m) await ensureGrant(s, m, 'Fellowship Leader', branchId, 'fellowship', fellowshipId);
        }
      }
    }
  });
}
