import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms & Conditions | Kharis Ministries',
  description: 'Terms of use for iKharis, the Kharis Ministries administration platform.',
};

/**
 * Bumped to 2026-12-v3 on 12/12/2026 with the other three consented
 * documents. Two reasons, and the second is the one that mattered.
 *
 * The published data protection contact changed from privacy@kharis.org to
 * dataprotection@kharis.org, which is what the approved Kharis Ministries
 * Privacy Statement names. That is a change to the words of this document.
 *
 * And the version shown here had drifted from the version the API records. A
 * member was shown "Version 2026-07-v1" while their acceptance was stored as
 * 2026-11-v2, so the string on the page did not identify the words they
 * agreed to, which is the one job that string has. All four documents now
 * display the version that is actually recorded.
 *
 * ── 2026-12-v4, 22/12/2026 ────────────────────────────────────────────────
 *
 * The three draft documents went final. Their "Draft for review" banners came
 * off, and the terms took three fixes from the reviewer: the liability cap no
 * longer references money paid (it swept in t-shirts and event tickets bought
 * through the church, which have nothing to do with the software), "we will
 * bump their version" became language a member can read, and the line about
 * closing your account now points at your branch pastor first.
 *
 * The confidentiality undertaking's §1 was rewritten from a list of five roles
 * into a test anyone can apply to themselves, because the list missed Gift Aid
 * Admins, safeguarding leads, membership admins, new believers mentors and
 * Main Pastors. `hasPrivilegedRole` was widened to match; see the comment
 * there, which is where the detail lives.
 *
 * ── 2026-12-v5, 28/12/2026 ─────────────────────────────────────
 *
 * The registered charity is named. "Kharis Ministries" is the name on
 * government records and it is what the privacy statement and the Gift Aid
 * pages already use, because a statutory reader and an HMRC declaration both
 * need the registered entity. The other three documents said "Kharis Church"
 * throughout and named the entity nowhere, so none of them identified who the
 * member was actually agreeing with.
 *
 * The terms, the acceptable use policy, the confidentiality undertaking and
 * the email templates now say Kharis Ministries throughout. Each of the three
 * documents keeps exactly one mention of the other name, in its opening
 * clause, so a member who only knows the church by its common name can still
 * tell these are the same body:
 *
 *   "...the internal church administration platform of Kharis Ministries
 *    ("we", "us", "the church"), the registered charity also known as
 *    Kharis Church."
 *
 * Everyday product copy is deliberately not swept: login, sign up, profile,
 * the documentation site and the mobile app all keep Kharis Church. A
 * charity's registered name and its common name are legitimately different,
 * and a member signing in is not a statutory reader.
 *
 * Done before launch deliberately. No member has accepted anything in
 * production yet, so this bump costs nothing today. The same edit after the
 * first sign-in is a church-wide forced re-accept, because consent-gate.ts
 * 403s every route but deletion and export until each member accepts again.
 */
const TERMS_VERSION = '2026-12-v5';
const TERMS_EFFECTIVE_DATE = '23 July 2026';

export default function TermsPage() {
  return (
    <article className="space-y-8 text-[15px] leading-relaxed text-foreground">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#5D3FD3]">
          Legal
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Terms &amp; Conditions</h1>
        <p className="text-sm text-muted-foreground">
          Effective {TERMS_EFFECTIVE_DATE} · Version {TERMS_VERSION}
        </p>
      </header>

      <section className="space-y-3">
        <p>
          These terms govern your use of iKharis, the internal church
          administration platform of <strong>Kharis Ministries</strong>
          (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;the church&rdquo;), the
          registered charity also known as Kharis Church. By creating an account
          or using iKharis, you agree to be bound by them. If you do not
          accept them, please do not use iKharis.
        </p>
        <p>
          These terms are governed by the law of England and Wales. Any
          dispute arising from them will be subject to the exclusive
          jurisdiction of the courts of England and Wales.
        </p>
      </section>

      <Section title="1. Your account">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            iKharis accounts are for individual members of Kharis Ministries. You
            must give accurate information when you sign up and keep it up
            to date on your profile.
          </li>
          <li>
            You are responsible for keeping your password confidential. Do
            not share your account with anyone else. If you think someone
            else has accessed your account, tell us immediately.
          </li>
          <li>
            You must be at least 16 to create your own iKharis account. If
            you are younger, a parent or guardian must complete iKharis
            forms on your behalf.
          </li>
        </ul>
      </Section>

      <Section title="2. Acceptable use">
        <p>
          You agree to use iKharis only for legitimate church-related purposes.
          In particular, you must not:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Use iKharis to send spam, harass any member, or share content
            that is unlawful, abusive, harmful or discriminatory
          </li>
          <li>
            Try to access accounts, records, or areas of iKharis that you
            have not been granted access to
          </li>
          <li>
            Interfere with the operation of iKharis, attempt to circumvent
            its security, or use automated scraping tools against it
          </li>
          <li>
            Copy, redistribute, or make commercial use of information you
            can only see because you are a Kharis Ministries member (for
            example, other members&rsquo; contact details)
          </li>
          <li>
            Impersonate anyone else or submit information about someone
            else without their permission
          </li>
        </ul>
      </Section>

      <Section title="3. Leaders and administrators">
        <p>
          Fellowship leaders, department leaders and branch administrators
          have additional responsibilities inside iKharis. If you hold one of
          these roles you agree to:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Use member data only for the pastoral, safeguarding and
            administrative purposes of the church
          </li>
          <li>
            Follow Kharis Ministries&rsquo;s safeguarding policy when recording,
            escalating or sharing safeguarding information
          </li>
          <li>
            Complete any training the church asks of role-holders before
            exercising elevated permissions
          </li>
        </ul>
        <p>
          Leadership access can be revoked at any time by the branch
          administrator or by Kharis Ministries leadership.
        </p>
      </Section>

      <Section title="4. Your data and privacy">
        <p>
          Our{' '}
          <Link
            href="/legal/privacy"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            Privacy Notice
          </Link>{' '}
          explains what personal data we collect, why we collect it, who
          it is shared with, how long we keep it, and how you can exercise
          your rights over it. By using iKharis you confirm you have read
          the Privacy Notice.
        </p>
      </Section>

      <Section title="5. Content you submit">
        <p>
          iKharis lets you submit information about yourself and, in some
          cases, on behalf of a family member or a first-time visitor
          (with their permission). You confirm that any information you
          submit is accurate to the best of your knowledge and that you
          have any consent needed from other people whose information you
          include.
        </p>
        <p>
          Kharis Ministries may use information you submit for the pastoral,
          safeguarding and administrative purposes described in the
          Privacy Notice. Content you submit remains yours; you grant the
          church a licence to use it for those purposes.
        </p>
      </Section>

      <Section title="6. Availability">
        <p>
          We work to keep iKharis available and reliable, but we do not
          guarantee that it will be uninterrupted or error-free. We may
          need to take iKharis offline for maintenance from time to time,
          and third-party outages (for example at our hosting or email
          providers) may affect availability. We are not liable for losses
          caused by short-term unavailability.
        </p>
      </Section>

      <Section title="7. Suspension and termination">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            You may close your account at any time by contacting a leader
            or emailing{' '}
            <a
              href="mailto:dataprotection@kharis.org"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              dataprotection@kharis.org
            </a>
            .
          </li>
          <li>
            We may suspend or close your account if you materially breach
            these terms, if you leave the church, or if your continued
            access would pose a safeguarding risk. Where possible we will
            explain the reason.
          </li>
          <li>
            When your account is closed we retain and delete data as
            described in the Privacy Notice.
          </li>
        </ul>
      </Section>

      <Section title="8. Intellectual property">
        <p>
          The iKharis platform, its design and its source code are the
          property of Kharis Ministries or its licensors. Your account gives
          you a personal, non-transferable right to use iKharis while you
          are a member; it does not transfer any ownership.
        </p>
      </Section>

      <Section title="9. Warranties and liability">
        <p>
          iKharis is provided to you free of charge, &ldquo;as is&rdquo; and
          &ldquo;as available&rdquo;. To the fullest extent allowed by law,
          Kharis Ministries excludes all implied warranties.
        </p>
        <p>
          Nothing in these terms limits our liability for death or personal
          injury caused by negligence, for fraud, or for any liability that
          cannot be excluded or limited under English law. That includes your
          right to compensation under data protection law if we mishandle your
          personal information.
        </p>
        <p>
          Payments you make to the church, such as for event tickets,
          conference fees or merchandise, are separate from these terms and are
          not affected by this section.
        </p>
      </Section>

      <Section title="10. Changes to these terms">
        <p>
          When we make a significant change to these terms, we will ask you to
          read and accept the new version the next time you sign in. Small
          corrections, such as fixing a typo, will not need your acceptance
          again.
        </p>
        <p>
          If you would rather not accept a change, you can talk to your branch
          pastor, or you can close your account at any time.
        </p>
      </Section>

      <Section title="11. Contact">
        <p>
          Kharis Ministries:{' '}
          <a
            href="mailto:dataprotection@kharis.org"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            dataprotection@kharis.org
          </a>
        </p>
      </Section>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}
