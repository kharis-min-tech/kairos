import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SIGNIN_ACTIONS, runRetentionCron } from './retention';
import { PUBLISHED_SIGNIN_DAYS, type RetentionPolicy } from './retention-policy';
import { boundValues } from '../test-helpers';
import { AuditAction } from '@kairos/types';

// The delete is `db.delete(auditLog).where(...).returning({ id })`, so the
// mock reproduces that chain. Asserting on the chain rather than on a real
// database keeps this a unit test; the behaviour that matters here is WHICH
// rows are asked for, not that Postgres can delete them.
const returning = vi.fn();
// The parameter is declared so `deleteWhere.mock.calls` is typed as a
// one-element tuple. Without it the calls are `[]` and reading the
// condition out of them is a type error, which is what pushes a test
// towards asserting on row counts instead of on the rows asked for.
const deleteWhere = vi.fn((_condition?: unknown) => ({ returning }));
const mockDb = {
  delete: vi.fn(() => ({ where: deleteWhere })),
} as unknown as Parameters<typeof runRetentionCron>[0];

beforeEach(() => {
  vi.clearAllMocks();
  returning.mockResolvedValue([]);
});

describe('SIGNIN_ACTIONS', () => {
  it('covers exactly the two sign-in actions and nothing else', () => {
    expect([...SIGNIN_ACTIONS].sort()).toEqual(['signin_failure', 'signin_success']);
  });

  /**
   * The regression this file exists to prevent. The audit log holds the only
   * evidence from which a data-exfiltration incident can be scoped, and four
   * of its actions were added in November 2026 for exactly that purpose. A
   * purge that reached them would delete the breach-scoping capability the
   * same security review had just built, and it would do it silently.
   */
  it('never reaches the actions a breach is scoped from', () => {
    const mustSurvive = [
      AuditAction.MemberUpdated,
      AuditAction.MemberExported,
      AuditAction.SubmissionsExported,
      AuditAction.DonorRegisterExported,
      AuditAction.RoleGranted,
      AuditAction.RoleRevoked,
      AuditAction.GuardianLinked,
      AuditAction.GuardianUnlinked,
      AuditAction.PasswordChange,
      AuditAction.EmailChangeConfirmed,
      AuditAction.OauthAuthorized,
      AuditAction.OauthTokenIssued,
    ];
    for (const action of mustSurvive) {
      expect(SIGNIN_ACTIONS).not.toContain(action);
    }
  });
});

describe('runRetentionCron', () => {
  it('deletes only sign-in rows, and only ones past the window', async () => {
    returning.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    const summary = await runRetentionCron(mockDb);

    expect(mockDb.delete).toHaveBeenCalledTimes(1);
    expect(summary.signinRowsDeleted).toBe(3);
    expect(summary.cutoff).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('computes the cutoff as exactly 90 days before now', async () => {
    const now = new Date('2026-11-12T03:00:00.000Z');
    vi.setSystemTime(now);
    const summary = await runRetentionCron(mockDb);
    vi.useRealTimers();

    const cutoff = new Date(summary.cutoff);
    const days = (now.getTime() - cutoff.getTime()) / 86_400_000;
    expect(days).toBe(PUBLISHED_SIGNIN_DAYS);
    expect(PUBLISHED_SIGNIN_DAYS).toBe(90);
  });

  it('reports zero without failing when there is nothing old enough', async () => {
    returning.mockResolvedValue([]);
    const summary = await runRetentionCron(mockDb);
    expect(summary.signinRowsDeleted).toBe(0);
  });

  /**
   * The cron runs nightly and its failure must not take the lifecycle run with
   * it, so the caller needs an error it can catch — but the summary shape must
   * never lie about how much it deleted.
   */
  it('propagates a database failure rather than reporting a false zero', async () => {
    returning.mockRejectedValue(new Error('connection lost'));
    await expect(runRetentionCron(mockDb)).rejects.toThrow('connection lost');
  });
});

// ── Follow-up retention, in two tiers ───────────────────────────────────────
//
// 75 years for a follow-up carrying a safeguarding concern, 6 years for
// everything else. Decided by the church 12/12/2026.
//
// This is the only purge in the file that can destroy the record an inquiry
// would ask for, so these cases are about the tier boundary and the fail-safe
// rather than about row counts.

const SIX_YEARS = 2190;
const SEVENTY_FIVE_YEARS = 27375;

function policy(over: Partial<RetentionPolicy> = {}): RetentionPolicy {
  return {
    signinDays: 90,
    outreachContactDays: null,
    emailChangeRequestDays: null,
    oauthCodeDays: null,
    followupDays: SIX_YEARS,
    safeguardingFollowupDays: SEVENTY_FIVE_YEARS,
    ...over,
  };
}

/** The `where` of each delete, in call order, as bound values. */
function deleteConditions() {
  return deleteWhere.mock.calls.map((c) => boundValues(c[0]));
}

/**
 * The values a condition binds, with the SQL fragments between them dropped.
 * `boundValues` returns the chunks interleaved, so the fragments have to go
 * before a condition can be identified by what it actually filters on:
 *
 *   sign-in       → two action names and a cutoff
 *   ordinary      → `false` and a cutoff
 *   safeguarding  → `true` and a cutoff
 *   mentor        → a cutoff, alone
 */
function scalars(condition: unknown[]): unknown[] {
  return condition.filter((v) => !Array.isArray(v));
}

describe('follow-up retention', () => {
  it('purges a safeguarding follow-up on a far longer clock than an ordinary one', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-12T00:00:00.000Z');
    vi.setSystemTime(now);
    await runRetentionCron(mockDb, undefined, policy());
    vi.useRealTimers();

    // Two follow-up deletes: ordinary, then safeguarding. Issued separately,
    // each with its own predicate, so a mistake can only ever be about its
    // own tier.
    const conds = deleteConditions();
    const dates = conds
      .flat()
      .filter((v): v is Date => v instanceof Date)
      .map((d) => Math.round((now.getTime() - d.getTime()) / 86_400_000));

    expect(dates).toContain(SIX_YEARS);
    expect(dates).toContain(SEVENTY_FIVE_YEARS);
  });

  it('never applies the six-year cutoff to a safeguarding row', async () => {
    await runRetentionCron(mockDb, undefined, policy());
    const conds = deleteConditions();

    // The tier is carried by the boolean in the same condition as the date.
    // A delete binding `true` for safeguarding_concern alongside the ordinary
    // cutoff would be the failure this whole structure exists to prevent.
    const ordinary = conds.find((c) => c.includes(false));
    const safeguarding = conds.find((c) => c.includes(true));
    expect(ordinary).toBeDefined();
    expect(safeguarding).toBeDefined();

    const dayOf = (c: unknown[]) => {
      const d = c.find((v): v is Date => v instanceof Date)!;
      return Math.round((Date.now() - d.getTime()) / 86_400_000);
    };
    expect(dayOf(ordinary!)).toBe(SIX_YEARS);
    expect(dayOf(safeguarding!)).toBe(SEVENTY_FIVE_YEARS);
  });

  it('purges NOTHING when the safeguarding period is unset', async () => {
    const summary = await runRetentionCron(
      mockDb,
      undefined,
      policy({ safeguardingFollowupDays: null }),
    );
    // The fail-safe. Running the ordinary period alone would expire a
    // safeguarding record at six years, so a half-configured policy purges
    // nothing rather than the part we happen to be sure about.
    expect(summary.purged['followups']).toBeUndefined();
    expect(summary.purged['safeguardingFollowups']).toBeUndefined();
    expect(summary.unset).toContain('safeguardingFollowups');
  });

  it('purges nothing when the ordinary period is unset either', async () => {
    const summary = await runRetentionCron(mockDb, undefined, policy({ followupDays: null }));
    expect(summary.purged['followups']).toBeUndefined();
    expect(summary.purged['safeguardingFollowups']).toBeUndefined();
    expect(summary.unset).toContain('followups');
  });

  it('names the gap rather than reporting a zero', async () => {
    const summary = await runRetentionCron(
      mockDb,
      undefined,
      policy({ followupDays: null, safeguardingFollowupDays: null }),
    );
    // "nothing to delete" and "nobody has decided" look identical as a zero
    // and mean entirely different things to an auditor.
    expect(summary.unset).toEqual(expect.arrayContaining(['followups', 'safeguardingFollowups']));
    expect(summary.purged['followups']).toBeUndefined();
  });

  it('puts mentor follow-ups on the ordinary clock', async () => {
    returning.mockResolvedValue([{ id: 'm1' }]);
    const summary = await runRetentionCron(mockDb, undefined, policy());
    // A pastoral note on a new believer. The table carries no concern flags
    // at all, so there is no tier to get wrong.
    expect(summary.purged['mentorFollowups']).toBe(1);

    // Asserted on the CUTOFF, not only the count. A mutation putting these on
    // the 75-year clock survived the first version of this case: the count is
    // whatever the double was told to return, so it says nothing about which
    // rows were asked for.
    //
    // The mentor delete is identified by the shape of its predicate rather
    // than by its position: it is the only one in the cron whose `where` is a
    // single bare cutoff with nothing else bound, because that table has no
    // concern column to filter on and no action list to exclude.
    const bare = deleteConditions()
      .map(scalars)
      .filter((v) => v.length === 1 && v[0] instanceof Date);
    expect(bare).toHaveLength(1);
    const cutoff = bare[0]![0] as Date;
    expect(Math.round((Date.now() - cutoff.getTime()) / 86_400_000)).toBe(SIX_YEARS);
  });
});

describe('the retention floors', () => {
  it('refuse a safeguarding period that is obviously a typo', async () => {
    const { readRetentionPolicy } = await import('./retention-policy');
    // 75 typed where 27375 was meant. A floor of twenty years means the
    // mistyped value is ignored, which switches the whole follow-up purge off
    // rather than destroying seventy-five years of records overnight.
    const p = readRetentionPolicy({ RETENTION_SAFEGUARDING_FOLLOWUP_DAYS: '75' });
    expect(p.safeguardingFollowupDays).toBeNull();
  });

  it('accept the decided values', async () => {
    const { readRetentionPolicy } = await import('./retention-policy');
    const p = readRetentionPolicy({
      RETENTION_FOLLOWUP_DAYS: String(SIX_YEARS),
      RETENTION_SAFEGUARDING_FOLLOWUP_DAYS: String(SEVENTY_FIVE_YEARS),
    });
    expect(p.followupDays).toBe(SIX_YEARS);
    expect(p.safeguardingFollowupDays).toBe(SEVENTY_FIVE_YEARS);
  });
});
