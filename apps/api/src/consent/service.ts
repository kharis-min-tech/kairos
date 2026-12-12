import { and, eq, desc } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { consentRecords } from '@kairos/database';
import {
  CONSENT_TYPES,
  CONSENT_TYPE_REQUIRED,
  CONSENT_TYPE_REQUIRED_FOR_PRIVILEGED,
  type ConsentType,
  type ConsentStatus,
} from '@kairos/types';

/**
 * Resolve the current version of each consent type from env. Bumping a
 * version triggers the re-prompt banner on next page load — no DB write
 * needed at deploy time.
 *
 * ── Why four of these moved to 2026-11-v2 ─────────────────────────────────
 *
 * The rebrand from Kairos to iKharis rewrote the body of the terms, the
 * privacy notice, the acceptable use policy and the confidentiality
 * undertaking. A consent record stores (member, type, VERSION), so the
 * version string is the only thing that identifies WHICH words somebody
 * agreed to. Editing the text while leaving the version alone would mean
 * every stored acceptance of `2026-07-v1` now points at a document that no
 * longer exists, and we could not show a member, an auditor or the ICO what
 * was actually accepted. That is an audit-integrity problem rather than a
 * legal one: a rename is not a material change to anyone's obligations.
 *
 * Bumping re-prompts everyone, which is normally a real cost and the reason
 * to think twice. It costs nothing today, because no environment holds member
 * data yet. This is therefore the cheapest moment this will ever be correct,
 * and leaving it until there is a population to re-prompt would turn a
 * one-line default into a decision with a price attached.
 *
 * `marketing` is deliberately NOT bumped. Its copy never named the product,
 * so its text is unchanged and re-asking for marketing consent would be
 * asking a fresh question we have no reason to ask.
 */

/**
 * ── Why `privacy` alone moved on to 2026-12-v3 ────────────────────────────
 *
 * The privacy notice in the app was an unapproved draft. It has been replaced
 * word for word by the approved Kharis Ministries Privacy Statement, which is
 * charity-wide rather than iKharis-specific. That is a material change and not
 * a rename: the controller is now named as Kharis Ministries rather than
 * Kharis Church, the contact address is dataprotection@kharis.org rather than
 * privacy@kharis.org, the statement covers everyone whose data the charity
 * holds rather than only people with an account, and the retention section
 * gives criteria rather than the seven specific periods the draft published.
 *
 * Somebody who accepted 2026-11-v2 agreed to different words, so their
 * acceptance cannot be carried over.
 *
 * ── Why terms, acceptable_use and admin_confidentiality followed ──────────
 *
 * The published data protection contact changed from privacy@kharis.org to
 * dataprotection@kharis.org, which is what the approved statement names.
 * All three documents carry that address, so all three changed.
 *
 * The second reason is the one that mattered. Each of those pages rendered
 * its own version constant, and all three still said `2026-07-v1` while this
 * function returned `2026-11-v2`. A member was shown one version string and
 * their acceptance was stored under another, which defeats the only purpose
 * the string has. The four pages and this map are now the same value, and
 * they should be changed together or not at all.
 *
 * `marketing` stays at 1.0. It has no page and no text of its own, so there
 * is nothing new to ask anybody.
 */
export function getCurrentConsentVersions(): Record<ConsentType, string> {
  return {
    terms: process.env['CONSENT_VERSION_TERMS'] ?? '2026-12-v3',
    privacy: process.env['CONSENT_VERSION_PRIVACY'] ?? '2026-12-v3',
    marketing: process.env['CONSENT_VERSION_MARKETING'] ?? '1.0',
    acceptable_use: process.env['CONSENT_VERSION_ACCEPTABLE_USE'] ?? '2026-12-v3',
    admin_confidentiality:
      process.env['CONSENT_VERSION_ADMIN_CONFIDENTIALITY'] ?? '2026-12-v3',
  };
}

/**
 * For every consent type, return the user's latest stored record + a
 * `needsAccept` flag based on whether the stored version matches the
 * current env-driven version. Required consents that have never been
 * granted (or were declined) always needAccept.
 *
 * `isPrivileged` toggles the required-map: users with a leadership /
 * administrative role must additionally accept the confidentiality
 * undertaking (`admin_confidentiality`). Defaults to false so ordinary
 * members and legacy callers see the same behavior they did before.
 */
export async function listConsentStatuses(
  db: Database,
  memberId: string,
  isPrivileged = false,
): Promise<ConsentStatus[]> {
  const versions = getCurrentConsentVersions();
  const requiredMap = isPrivileged
    ? CONSENT_TYPE_REQUIRED_FOR_PRIVILEGED
    : CONSENT_TYPE_REQUIRED;
  const rows = await db
    .select({
      consentType: consentRecords.consentType,
      version: consentRecords.version,
      granted: consentRecords.granted,
      grantedAt: consentRecords.grantedAt,
    })
    .from(consentRecords)
    .where(and(eq(consentRecords.memberId, memberId), eq(consentRecords.isActive, true)))
    .orderBy(desc(consentRecords.grantedAt));

  const latestPerType = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    if (!latestPerType.has(row.consentType)) {
      latestPerType.set(row.consentType, row);
    }
  }

  return CONSENT_TYPES.map((type) => {
    const stored = latestPerType.get(type);
    const required = requiredMap[type];
    const currentVersion = versions[type];
    const acceptedVersion = stored?.version ?? null;
    const granted = stored?.granted ?? null;

    // Required consents block usage until the current version is granted.
    // Optional consents never trigger needsAccept — they live on
    // /profile/settings/legal as a plain opt-in toggle.
    const needsAccept = required
      ? acceptedVersion !== currentVersion || granted !== true
      : false;

    return {
      consentType: type,
      currentVersion,
      acceptedVersion,
      granted,
      grantedAt: stored?.grantedAt.toISOString() ?? null,
      required,
      needsAccept,
    };
  });
}

/**
 * Insert a new consent record for the current env-driven version of the
 * given type. The partial unique index on (member, type, version)
 * guarantees one row per version, so re-recording is idempotent.
 */
export async function recordConsent(
  db: Database,
  memberId: string,
  consentType: ConsentType,
  granted: boolean,
): Promise<ConsentStatus> {
  const versions = getCurrentConsentVersions();
  const version = versions[consentType];

  const [existing] = await db
    .select({ id: consentRecords.id })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.memberId, memberId),
        eq(consentRecords.consentType, consentType),
        eq(consentRecords.version, version),
        eq(consentRecords.isActive, true),
      ),
    )
    .limit(1);

  const now = new Date();
  if (existing) {
    await db
      .update(consentRecords)
      .set({ granted, grantedAt: now })
      .where(eq(consentRecords.id, existing.id));
  } else {
    await db.insert(consentRecords).values({
      memberId,
      consentType,
      version,
      granted,
      grantedAt: now,
    });
  }

  return {
    consentType,
    currentVersion: version,
    acceptedVersion: version,
    granted,
    grantedAt: now.toISOString(),
    required: CONSENT_TYPE_REQUIRED[consentType],
    needsAccept: CONSENT_TYPE_REQUIRED[consentType] ? !granted : false,
  };
}
