import Link from 'next/link';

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
export const CONFIDENTIALITY_VERSION = '2026-12-v5';
export const CONFIDENTIALITY_EFFECTIVE_DATE = '28 July 2026';

/**
 * The Confidentiality & Data Handling Undertaking body, rendered as an
 * <article>. Consumed by both the standalone /legal/confidentiality page and
 * the /accept-policies gate.
 */
export function ConfidentialityBody() {
  return (
    <article className="space-y-8 text-[15px] leading-relaxed text-foreground">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#5D3FD3]">
          Legal
        </p>
        <h1 className="text-3xl font-bold tracking-tight">
          Confidentiality &amp; Data Handling Undertaking
        </h1>
        <p className="text-sm text-muted-foreground">
          Effective {CONFIDENTIALITY_EFFECTIVE_DATE} · Version{' '}
          {CONFIDENTIALITY_VERSION}
        </p>
      </header>

      <section className="space-y-3">
        <p>
          This undertaking is a written agreement between{' '}
          <strong>Kharis Ministries</strong>, the registered charity also
          known as Kharis Church (&ldquo;the church&rdquo;), and any person whose position lets them see personal
          information about other members that an ordinary member does not see.
          Most of those positions are roles inside iKharis, the church&rsquo;s
          internal platform, and section 1 lists them. It exists because that
          access carries responsibilities, and the law requires the church to
          set them out in writing.
        </p>
        <p>
          You are asked to accept this undertaking the first time you sign in
          after being granted a covered role, and again whenever this document
          is significantly updated. <strong>Until you accept it, you will not
          be able to use iKharis at all</strong>, beyond downloading your own
          data or closing your account. That is deliberate: the access and the
          responsibility arrive together, and neither waits for the other.
        </p>
      </section>

      <Section title="1. Who this undertaking applies to">
        <p>
          <strong>
            This undertaking applies to you if your position in the church lets
            you see personal information about other people that an ordinary
            member cannot see.
          </strong>{' '}
          That is the test. The list below is who it covers today, but if your
          role gives you that access and is not named here, the undertaking
          still applies to you.
        </p>
        <p>You will be asked to accept it if you are any of the following:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong>A branch pastor or branch administrator</strong>, including
            a Main Pastor, Branch System Administrator or Branch Data
            Administrator. You can see member records for your branch, and a
            Main Pastor can also see safeguarding records.
          </li>
          <li>
            <strong>A safeguarding lead or safeguarding head</strong>. You can
            see safeguarding and welfare concerns, which are among the most
            sensitive records the church holds.
          </li>
          <li>
            <strong>A fellowship leader or co-leader</strong>, or a{' '}
            <strong>department lead or deputy</strong>. You can see personal
            details of the people in your group, which for a department
            includes uniform sizes and rota assignments.
          </li>
          <li>
            <strong>A Gift Aid administrator</strong>. You can see donors&rsquo;
            names, home addresses and the declarations they have made, which
            the church must keep as evidence for HMRC.
          </li>
          <li>
            <strong>
              A membership administrator or champion, or a new believers mentor
              or teacher
            </strong>
            . You can see the records of the people you are responsible for.
          </li>
          <li>
            <strong>Anyone else who handles personal information</strong> held
            by the church, whether or not they hold one of the roles above, and
            whether they do so inside iKharis or outside it. If you are asked to
            accept this undertaking, it is because your work involves other
            people&rsquo;s information.
          </li>
        </ul>
      </Section>

      <Section title="2. Legal framework">
        <p>
          The church is the <strong>data controller</strong> for personal data
          held in iKharis. This undertaking is the written authority required by
          Article 32(4) of the UK GDPR, which says that any person acting under
          the authority of a data controller who has access to personal data
          must not process it except on instructions from the controller.
        </p>
        <p>Related obligations sit under:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>the UK General Data Protection Regulation (UK GDPR);</li>
          <li>the UK Data Protection Act 2018;</li>
          <li>the Computer Misuse Act 1990;</li>
          <li>the safeguarding duties that apply to work with children and vulnerable adults;</li>
          <li>
            the church&rsquo;s{' '}
            <Link
              href="/legal/acceptable-use"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Acceptable Use Policy
            </Link>{' '}
            and{' '}
            <Link
              href="/legal/privacy"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Privacy Notice
            </Link>
            .
          </li>
        </ul>
      </Section>

      <Section title="3. What counts as confidential information">
        <p>
          For the purposes of this undertaking, &ldquo;confidential
          information&rdquo; means any information about an identified or
          identifiable person that you see, hear, are told, or otherwise
          receive because of your iKharis role, including but not limited to:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>name, address, email, phone, date of birth, gender;</li>
          <li>emergency contacts and family relationships;</li>
          <li>fellowship or department membership, attendance patterns, and rota assignments;</li>
          <li>new-believer discipleship progress, mentor session notes, and follow-up records;</li>
          <li>
            safeguarding notes, health information, information about a
            child&rsquo;s circumstances, and any pastoral note recorded in
            connection with a member;
          </li>
          <li>form submissions (baptism, testimony, altar-call responses, baby dedication and similar);</li>
          <li>consent records and audit trail;</li>
          <li>any financial information the church may in future hold about members;</li>
          <li>
            operational information about the church that has not been
            publicly announced: for example internal decisions, plans,
            or ongoing safeguarding investigations.
          </li>
        </ul>
        <p>
          Information does <em>not</em> stop being confidential simply because
          it is spoken aloud in a meeting, printed on a rota, shown on a
          screen, or shared informally by another leader. Treat it as
          confidential unless the church has publicly released it.
        </p>
      </Section>

      <Section title="4. Your obligations">
        <p>By accepting this undertaking you agree that you will:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Only access confidential information you genuinely need to do the
            role the church has given you. You will not browse member records
            out of curiosity or for any personal reason.
          </li>
          <li>
            Only use confidential information for the pastoral, administrative,
            or safeguarding purposes that go with your role. You will not use
            it for personal, commercial, political, marketing, evangelism, or
            fundraising purposes outside those purposes.
          </li>
          <li>
            Not disclose confidential information to anyone (including
            your spouse, family, other church members, other churches, or
            external services) unless (a) the recipient also holds a
            church role that lawfully requires them to see it, or (b) a Branch
            Administrator or an appointed Data Protection contact has given
            written approval.
          </li>
          <li>
            Not download, screenshot, print, forward, copy or export
            confidential information to any personal device, personal email
            account, personal cloud storage, personal spreadsheet, personal
            messaging app, or personal notebook, unless a leader has
            specifically asked you to as part of your role and you delete the
            copy as soon as the task is complete.
          </li>
          <li>
            Only use church-approved devices and connections in the way the{' '}
            <Link
              href="/legal/acceptable-use"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Acceptable Use Policy
            </Link>{' '}
            describes, and keep those devices patched, password- or
            PIN-protected, and locked when unattended.
          </li>
          <li>
            Report immediately, and no later than 24 hours, any suspected loss
            of confidential information, unauthorised access to your account,
            or breach of this undertaking, to{' '}
            <a
              href="mailto:dataprotection@kharis.org"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              dataprotection@kharis.org
            </a>
            . Early reporting is protective; delayed reporting is not.
          </li>
          <li>
            Comply promptly with any request from the church to correct,
            restrict, delete, or transfer personal data, and support the
            church in responding to any request from a data subject or a
            regulator.
          </li>
          <li>
            When your role ends, because you step down, are reassigned,
            or leave the church, return or securely delete any copies of
            confidential information in your possession and confirm you have
            done so.
          </li>
        </ul>
      </Section>

      <Section title="5. Special care for safeguarding and children">
        <p>
          Information relating to a safeguarding concern, or to a person under
          18, must be handled with the highest level of care. You must not
          discuss such information outside the confidential channels the
          church has established for it, and you must escalate any concern to
          the Designated Safeguarding Lead without delay. Where this
          undertaking and the church&rsquo;s safeguarding policy overlap, the
          safeguarding policy takes precedence.
        </p>
      </Section>

      <Section title="6. Monitoring and audit">
        <p>
          The church logs administrator and leader actions in iKharis (
          sign-ins, permission changes, exports, and access to sensitive
          screens) and may review those logs where there is reasonable
          suspicion of a breach of this undertaking. Monitoring is carried out
          in line with our{' '}
          <Link
            href="/legal/privacy"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            Privacy Notice
          </Link>{' '}
          and applicable law.
        </p>
      </Section>

      <Section title="7. Duration">
        <p>
          This undertaking is in force for as long as you hold any covered
          role. The obligation of confidentiality continues after your role
          ends and does not expire, because the underlying personal data
          remains sensitive regardless of whether you can still see it in
          iKharis.
        </p>
      </Section>

      <Section title="8. Consequences of breach">
        <p>Breaching this undertaking is serious. The church may:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Suspend or revoke your iKharis role with immediate effect.</li>
          <li>Suspend or terminate your iKharis account entirely.</li>
          <li>
            Follow up through the church&rsquo;s pastoral, disciplinary or
            employment processes as applicable.
          </li>
          <li>
            Report the breach to the UK Information Commissioner&rsquo;s
            Office, the Police, or another regulator where the law requires
            it.
          </li>
          <li>
            Pursue any civil claim available to it, including damages for
            losses caused by the breach.
          </li>
        </ul>
        <p>
          You may also incur personal liability under the UK Data Protection
          Act 2018 (which makes it an offence to knowingly or recklessly
          obtain, disclose or retain personal data without the
          controller&rsquo;s consent) and the Computer Misuse Act 1990.
        </p>
      </Section>

      <Section title="9. Confirmation">
        <p>By accepting this undertaking you confirm that:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            you have read and understood this document, the{' '}
            <Link
              href="/legal/acceptable-use"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Acceptable Use Policy
            </Link>
            , and the{' '}
            <Link
              href="/legal/privacy"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Privacy Notice
            </Link>
            ;
          </li>
          <li>you have had the opportunity to ask questions about it;</li>
          <li>you agree, personally, to be bound by the obligations above;</li>
          <li>
            you understand that Kharis Ministries will keep a
            timestamped record of your acceptance as the evidence required by
            UK GDPR Article 32(4).
          </li>
        </ul>
      </Section>

      <Section title="10. Contact">
        <p>
          Questions about this undertaking can be sent to{' '}
          <a
            href="mailto:dataprotection@kharis.org"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            dataprotection@kharis.org
          </a>
          .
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
