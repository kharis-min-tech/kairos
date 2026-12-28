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
export const AUP_VERSION = '2026-12-v5';
export const AUP_EFFECTIVE_DATE = '28 July 2026';

/**
 * The Acceptable Use Policy body, rendered as an <article>. Consumed by both
 * the standalone /legal/acceptable-use page and the /accept-policies gate.
 * Kept as a body component (no page-level chrome) so it can be embedded in a
 * scrollable panel above an acceptance checkbox.
 */
export function AcceptableUseBody() {
  return (
    <article className="space-y-8 text-[15px] leading-relaxed text-foreground">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#5D3FD3]">
          Legal
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Acceptable Use Policy</h1>
        <p className="text-sm text-muted-foreground">
          Effective {AUP_EFFECTIVE_DATE} · Version {AUP_VERSION}
        </p>
      </header>

      <section className="space-y-3">
        <p>
          iKharis is the internal platform <strong>Kharis Ministries</strong>,
          the registered charity also known as Kharis Church, uses to keep in
          touch with its members, run fellowships and departments, and support
          pastoral care. Because iKharis holds real information about real
          people, everyone who signs in agrees to a shared set of rules for how
          they will behave inside the platform. This policy sets out those
          rules.
        </p>
        <p>
          If you are ever unsure whether something you are about to do is
          acceptable, please pause and ask a leader or contact us at{' '}
          <a
            href="mailto:dataprotection@kharis.org"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            dataprotection@kharis.org
          </a>
          .
        </p>
      </section>

      <Section title="1. Who this policy applies to">
        <p>
          This policy applies to every person who signs into iKharis:
          members of Kharis Ministries, fellowship and department leaders, branch
          administrators, and any volunteer or member of staff who has been
          granted access.
        </p>
        <p>
          You are asked to accept this policy explicitly, by ticking a box that
          says you have read it, before you can use iKharis. We record that you
          accepted it, which version you accepted, and when. You will be asked
          again if we make a significant change. You can read it at any time
          from your profile settings.
        </p>
      </Section>

      <Section title="2. Your account is yours alone">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Do not share your iKharis password with anyone, including your
            spouse, children, or a leader. If a leader needs information, they
            have their own account.
          </li>
          <li>
            Do not sign in with someone else&rsquo;s account, and do not ask
            anyone to sign in with yours.
          </li>
          <li>
            Choose a password you do not use anywhere else, and where offered,
            turn on multi-factor authentication (MFA).
          </li>
          <li>
            Lock or sign out of iKharis when you leave a shared device
            unattended.
          </li>
          <li>
            You are responsible for everything done under your account. If you
            believe someone has used your account without your permission, tell
            us at once at{' '}
            <a
              href="mailto:dataprotection@kharis.org"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              dataprotection@kharis.org
            </a>
            .
          </li>
        </ul>
      </Section>

      <Section title="3. Handling other people's data">
        <p>
          iKharis may show you personal information about other members,
          for example the phone number of someone in your fellowship, a
          new-believer&rsquo;s discipleship notes, or a child&rsquo;s emergency
          contact. That information is entrusted to you for one purpose only:
          to help you serve your role in the church.
        </p>
        <p>You must not:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Use member details you see in iKharis for personal reasons, business
            activity, political campaigning, or evangelism outside the flow of
            your ministry role.
          </li>
          <li>
            Download, screenshot, print, forward, or copy member data to any
            personal device, personal email account, or personal spreadsheet,
            unless a leader has specifically asked you to as part of your role
            and you delete the copy when you are done.
          </li>
          <li>
            Share member data with anyone outside Kharis Ministries,
            including family, friends, other churches, or external services
            without written approval from a Branch Administrator or the
            Data Protection contact.
          </li>
          <li>
            Discuss personal details of individual members outside meetings
            where that discussion is genuinely necessary for their pastoral
            care.
          </li>
          <li>
            Try to look at data you have no legitimate reason to access, even
            if the system technically allows it. If something you can see feels
            like more than you need, report it and we will fix the permissions.
          </li>
        </ul>
        <p>
          Special care applies to safeguarding notes, information about
          children, health information, and information about someone&rsquo;s
          personal or family circumstances. Treat these with the highest level
          of confidentiality.
        </p>
      </Section>

      <Section title="4. Artificial intelligence (AI) tools">
        <p>
          AI assistants such as ChatGPT, Copilot, Gemini and the AI features
          built into other apps are useful, and the church does not ask you to
          avoid them. This section is about one thing: what you must never put
          into one.
        </p>
        <p>
          <strong>
            Do not enter another person&rsquo;s information into any AI tool.
          </strong>{' '}
          That includes names, addresses, phone numbers, email addresses,
          photographs, attendance, giving, follow-up notes, discipleship notes,
          and anything at all about a child or about a safeguarding or welfare
          concern. It makes no difference whether the tool is free or paid, or
          whether you are the only person who will see the answer.
        </p>
        <p>
          The reason is simple. Once you paste something into an AI tool it has
          left the church&rsquo;s control. It may be stored, it may be read by
          the company that runs the tool, and it may be used to train future
          versions. We can no longer delete it if that person asks us to, and we
          promised them in our privacy notice that we could. Pasting a
          member&rsquo;s details into an AI tool is a data breach in the same
          way that emailing them to a stranger would be, and it must be reported
          in the same way (see section 8).
        </p>
        <p>You may use AI tools to help with church work that involves nobody&rsquo;s
          personal information. Drafting a notice, rewording an announcement,
          summarising a passage, or getting help with a spreadsheet formula are
          all fine. Two conditions:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong>Read it before you send it.</strong> AI tools state wrong
            things confidently. Whatever you send out is yours, not the
            tool&rsquo;s, and you are answerable for it.
          </li>
          <li>
            <strong>
              Do not let an AI tool decide anything about a person.
            </strong>{' '}
            Approving a membership application, weighing a safeguarding
            concern, deciding what pastoral care someone needs, or judging
            whether somebody is ready for a role are decisions for a person who
            knows them. Use AI to help you write; never to help you judge.
          </li>
        </ul>
        <p>
          iKharis itself does not send your data to any AI tool. If that ever
          changes, we will tell you before it does and update the privacy
          notice first.
        </p>
      </Section>

      <Section title="5. Behaviour inside the platform">
        <p>
          iKharis exists to build up the church family. When you interact with
          other members through iKharis (for example messaging a
          fellowship, updating notes about a follow-up, or posting an
          announcement) you must not:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Harass, bully, insult or discriminate against anyone.</li>
          <li>
            Use profanity, obscene language, or content that would embarrass or
            harm anyone if it were shared.
          </li>
          <li>
            Upload sexually explicit, violent, hateful or illegal material of
            any kind.
          </li>
          <li>
            Impersonate another person or misrepresent your role in the church.
          </li>
          <li>
            Use iKharis for personal business, gambling, political campaigning
            or paid promotion.
          </li>
          <li>
            Make commitments in the name of Kharis Ministries unless you have been
            authorised to do so.
          </li>
        </ul>
      </Section>

      <Section title="6. Keeping the platform secure">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Do not attempt to bypass, disable or interfere with any security
            control in iKharis, including permission checks, rate limits, or
            audit logging.
          </li>
          <li>
            Do not attempt to reverse-engineer, scrape, or automate iKharis in
            ways that were not intended, or run software against it that we
            have not published.
          </li>
          <li>
            Do not upload anything you know or suspect contains malware, or any
            file whose purpose is to damage, disrupt or gain unauthorised
            access to iKharis or any device connecting to it.
          </li>
          <li>
            Do not connect your iKharis account to third-party services (browser
            extensions, integrations, bots) unless we have listed that
            integration as supported.
          </li>
        </ul>
      </Section>

      <Section title="7. Monitoring">
        <p>
          To keep iKharis safe and available, we monitor how it is used. We keep
          audit logs of sign-ins, permission changes, and administrator
          actions. If we have reason to suspect a breach of this policy or of
          the law, a Branch Administrator or an appointed leader may review
          those logs. Any monitoring is carried out in line with our{' '}
          <Link
            href="/legal/privacy"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            Privacy Notice
          </Link>
          , the UK Data Protection Act 2018, and the UK GDPR.
        </p>
      </Section>

      <Section title="8. Reporting concerns">
        <p>
          If you notice something that looks like misuse of iKharis (for
          example another user sharing member information inappropriately, a
          screen you can see that you don&rsquo;t think you should, or an
          apparent security weakness) please report it promptly to your
          fellowship or department leader, to a Branch Administrator, or
          directly to us at{' '}
          <a
            href="mailto:dataprotection@kharis.org"
            className="font-medium text-[#5D3FD3] hover:underline"
          >
            dataprotection@kharis.org
          </a>
          . We treat reports in confidence and will not penalise anyone for
          raising a concern in good faith.
        </p>
      </Section>

      <Section title="9. Consequences of breaking this policy">
        <p>If you break this policy, we may:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Suspend or withdraw your access to iKharis, or to specific parts of
            it.
          </li>
          <li>
            Remove any leadership or administrative role you hold within the
            platform.
          </li>
          <li>
            Follow up through the church&rsquo;s pastoral and disciplinary
            processes.
          </li>
          <li>
            Report serious misuse to the UK Information Commissioner&rsquo;s
            Office, the Police, or another regulator where the law requires it.
          </li>
        </ul>
        <p>
          Some breaches, particularly ones that involve the personal
          data of others, may also amount to offences under the UK Data
          Protection Act 2018 or the Computer Misuse Act 1990, for which you
          could be personally liable.
        </p>
      </Section>

      <Section title="10. Related documents">
        <p>Please read this policy alongside:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            our{' '}
            <Link
              href="/legal/privacy"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Privacy Notice
            </Link>{' '}
            sets out how the church handles your personal data;
          </li>
          <li>
            our{' '}
            <Link
              href="/legal/terms"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Terms &amp; Conditions
            </Link>{' '}
            is the agreement that governs your use of iKharis; and
          </li>
          <li>
            if your role lets you see personal information about other
            people that an ordinary member cannot see, our{' '}
            <Link
              href="/legal/confidentiality"
              className="font-medium text-[#5D3FD3] hover:underline"
            >
              Confidentiality &amp; Data Handling Undertaking
            </Link>
            .
          </li>
        </ul>
      </Section>

      <Section title="11. Changes to this policy">
        <p>
          We may update this policy from time to time. When we make a
          significant change, we will ask you to read and accept the new
          version the next time you sign in. Small corrections, such as fixing
          a typo, will not need your acceptance again.
        </p>
      </Section>

      <Section title="12. Contact">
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
