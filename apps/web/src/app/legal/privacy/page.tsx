import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Statement | Kharis Ministries',
  description:
    'How Kharis Ministries collects, uses, shares and protects your personal data.',
};

/**
 * The approved Kharis Ministries Privacy Statement, reproduced word for word.
 *
 * This page is a TRANSCRIPTION, not a document written here. The approved
 * version is the charity-wide statement last updated November 2026; the words
 * below are that statement and nothing else. Do not edit the prose to match a
 * code change, and do not add a disclosure here that the approved statement
 * does not make: the two would then disagree, and this copy is the one a
 * member reads while signed in.
 *
 * Section 2, on the Data Protection Officer, is correct as it stands.
 * Confirmed 12/12/2026: no DPO is designated, and the Data Protection Team
 * overseen by the Board holds the responsibility. The security documents used
 * to name an individual as DPO and have been corrected to match this, not the
 * other way round. Art. 13(1)(b) asks for a DPO's contact details only where
 * one is designated, so nothing is owed here.
 *
 * If the system starts doing something this statement does not describe, the
 * fix is to get the statement amended and re-transcribe it, then bump
 * PRIVACY_VERSION and the matching default in
 * `apps/api/src/consent/service.ts`. A consent record stores
 * (member, type, version), so the version string is the only thing that
 * identifies WHICH words somebody agreed to.
 *
 * What this page REPLACED: an unapproved draft, headed "Draft for review",
 * written from what iKharis collects. It published seven specific retention
 * periods, including a promise that a member record is "anonymised or
 * deleted" six years after they leave. That promise is not true of a
 * follow-up carrying a safeguarding concern, which is kept for seventy five
 * years, so the draft had become a published statement the system
 * contradicted. The approved statement gives criteria rather than periods,
 * which UK GDPR Article 13(2)(a) allows, and section 13 already tells a
 * member that safeguarding records must be kept by law.
 *
 * ── 2026-12-v4, 22/12/2026 ────────────────────────────────────────────────
 *
 * **Not a word of this notice changed.** The version moved because all four
 * documents share one version string and move together: the other three went
 * final on 22/12/2026, so a member accepting 2026-12-v4 is accepting the set.
 * Splitting the versions so this page could stay at v3 would buy nothing and
 * cost the one guarantee the shared string gives, which is that an acceptance
 * identifies a known set of words.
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
 *
 * The statement's own words are untouched, as always. Only the version moves,
 * because the four documents are accepted as one set and three of them
 * changed.
 */
const PRIVACY_VERSION = '2026-12-v5';
const PRIVACY_LAST_UPDATED = 'November 2026';

export default function PrivacyPage() {
  return (
    <article className="space-y-8 text-[15px] leading-relaxed text-foreground">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#5D3FD3]">
          Legal
        </p>
        <h1 className="text-3xl font-bold tracking-tight">
          Kharis Ministries Privacy Statement
        </h1>
        <p className="text-sm text-muted-foreground">
          Registered Charity No. 1139291 · Last updated: {PRIVACY_LAST_UPDATED} ·
          Version {PRIVACY_VERSION}
        </p>
      </header>

      <Section title="1. Introduction">
        <p>Kharis Ministries is a registered charity in England and Wales (Charity No. 1139291) with congregations across the United Kingdom and a growing number of branches overseas. Kharis Ministries is the data controller for the personal data described in this statement. This means we decide why and how your personal data is used, and we are responsible for looking after it.</p>
        <p>This statement explains what personal data we collect, why we use it, who we share it with, how long we keep it, and the rights you have. It is written to meet our duties under the UK General Data Protection Regulation (UK GDPR), the Data Protection Act 2018 and the Privacy and Electronic Communications Regulations 2003 (PECR), all as amended by the Data (Use and Access) Act 2025.</p>
        <p>It applies to everyone whose personal data we hold, including congregation members, regular attendees, visitors, people who have expressed an interest in the church, outreach contacts, event attendees, volunteers, leaders and administrators, givers, children and young people in our ministries, parents and guardians, emergency contacts, couples we marry, people involved in a safeguarding or welfare concern, and anyone who contacts us online or in person.</p>
        <p>Personal data means any information about a living person who can be identified from it. When we say &ldquo;you&rdquo; or &ldquo;your&rdquo;, we mean the person the data is about.</p>
        <p className="italic">We will never sell your personal data. We will only use it for the purposes set out in this statement or explained to you when we collect it, or for a new purpose that is compatible with the original one.</p>
      </Section>

      <Section title="2. Who we are and how to contact us">
        <Table>
          {/* The approved statement gives this table no column headings. */}
          <tbody>
            <Tr>
              <Td bold>Data controller</Td>
              <Td>Kharis Ministries, Registered Charity No. 1139291</Td>
            </Tr>
            <Tr>
              <Td bold>Data protection contact</Td>
              <Td>Data Protection Team – <Mail /></Td>
            </Tr>
            <Tr>
              <Td bold>ICO registration number</Td>
              <Td>ZB659958</Td>
            </Tr>
            <Tr>
              <Td bold>Data Protection Officer</Td>
              <Td>We are not required by law to appoint a Data Protection Officer. Our Data Protection Team, overseen by the Board, is responsible for data protection.</Td>
            </Tr>
          </tbody>
        </Table>
      </Section>

      <Section title="3. What we collect">
        <p>We only collect personal data where we need it for a particular ministry or operational purpose. Depending on how you are involved with the church, this may include:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li><strong>Identity information</strong> – name, title, date of birth</li>
          <li><strong>Contact information</strong> – email address, phone number, postal address, emergency contact details</li>
          <li><strong>Church involvement</strong> – the branch you attend, membership status, KGroup, teams you serve on, events you attend, attendance records and discipleship stage</li>
          <li><strong>Faith journey information</strong> – decisions for faith, baptism, baby dedication, New Believers attendance, testimonies you choose to share, and pastoral and discipleship session notes</li>
          <li><strong>Health information</strong> – conditions, allergies, medication or access needs you tell us about for first aid, welfare, safeguarding or accessibility</li>
          <li><strong>Safeguarding information</strong> – information we need to keep children and adults at risk safe, including background checks where required</li>
          <li><strong>Financial information</strong> – giving records, Gift Aid declarations, and the name on your bank account so we can match bank transfers to your declaration (we never hold bank account numbers, sort codes or full payment card details)</li>
          <li><strong>Volunteer information</strong> – application details, references, availability and role information</li>
          <li><strong>Wedding information</strong> – details needed to arrange and register a marriage and give marriage preparation</li>
          <li><strong>Photographs, video and audio</strong> – taken at or streamed from services and events</li>
          <li><strong>Communications</strong> – emails, messages and forms you send us, and your communication preferences</li>
          <li><strong>Website and online data</strong> – see section 11. If you use our iKharis member platform, we also hold your login details (passwords are only stored in scrambled form), two-step sign-in settings, and records of when you sign in and which records you view, change or export</li>
        </ul>
        <SubHeading>Special category and criminal offence data</SubHeading>
        <p>Some of this information is given extra protection by law. This includes religious belief (simply being a member, attendee or giver at a church can reveal this), health information, and criminal offence information such as DBS check results. We only use this information where one of the conditions in Article 9 or Article 10 of the UK GDPR and Schedule 1 of the Data Protection Act 2018 applies, and we have an Appropriate Policy Document in place where the law requires one.</p>
      </Section>

      <Section title="4. Where we get your information from">
        <p>Most information comes directly from you – for example, when you fill in a membership, volunteer, event or other form, give your details at an outreach event, submit a testimony, give online or speak to a member of our team. We may also receive information about you from:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>a parent or guardian (for children), or a family member who names you as an emergency contact</li>
          <li>another Kharis branch, if you move between locations</li>
          <li>referees you name, and the DBS or our DBS umbrella body</li>
          <li>people who raise a safeguarding or welfare concern, and statutory agencies</li>
          <li>our giving platform (Tithe.ly) and event registration platforms, when you use them</li>
          <li>photographs and recordings taken at our services and events</li>
        </ul>
      </Section>

      <Section title="5. Our lawful bases for using your information">
        <p>We must have a lawful basis for each way we use personal data. The ones we rely on are:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li><strong>Consent</strong> – where you have given clear, freely given agreement, for example to publish your testimony, use a close-up photo of you or your child, or receive certain communications. You can withdraw consent at any time.</li>
          <li><strong>Contract</strong> – where we need the information to do something you have asked us to, such as arranging your membership, a wedding or your place at an event.</li>
          <li><strong>Legal obligation</strong> – where the law requires it, for example Gift Aid records for HMRC, marriage registration, safeguarding duties and reporting serious incidents to the Charity Commission.</li>
          <li><strong>Vital interests</strong> – where we need to protect someone’s life, for example in a medical emergency.</li>
          <li><strong>Legitimate interests</strong> – where using your information is necessary for the normal running of the church and is not outweighed by your rights and interests, for example pastoral follow-up, volunteer rotas, keeping members informed and church administration. We weigh our interests against yours before relying on this basis.</li>
          <li><strong>Recognised legitimate interests</strong> – the Data (Use and Access) Act 2025 lists certain purposes as recognised legitimate interests, including safeguarding vulnerable people, responding to emergencies, and detecting or preventing crime. Where we use information for these purposes – for example passing a safeguarding concern to the police or social services – we may rely on this basis.</li>
        </ul>
        <p>For special category and criminal offence data, we also rely on one of these conditions:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li><strong>Not-for-profit religious body</strong> (Article 9(2)(d) UK GDPR) – for information about the religious beliefs of our members, former members and people in regular contact with us, used in the course of our legitimate activities. We do not share this outside the church without your consent.</li>
          <li><strong>Explicit consent</strong> (Article 9(2)(a)) – for example, health information you choose to share with the Welfare team.</li>
          <li><strong>Vital interests</strong> (Article 9(2)(c)) – where someone cannot give consent and their life is at risk.</li>
          <li><strong>Substantial public interest</strong> (Article 9(2)(g) and Schedule 1 Part 2 DPA 2018) – including safeguarding of children and individuals at risk.</li>
          <li><strong>Legal claims</strong> (Article 9(2)(f)) – where we need to establish, exercise or defend legal claims.</li>
        </ul>
      </Section>

      <Section title="6. How we use your information">
        <p>The table below summarises whose information we use, why, and the lawful basis we rely on. The types of information we hold are set out in section 3, and the conditions we rely on for special category data in section 5.</p>
        <Table>
          <thead>
            <Tr>
              <Th>Who</Th>
              <Th>Purpose</Th>
              <Th>Lawful basis</Th>
            </Tr>
          </thead>
          <tbody>
            <Tr>
              <Td bold>Visitors &amp; first-time attendees</Td>
              <Td>To welcome you and follow up if you ask us to. We only hold your details if you choose to give them; nothing is collected simply because you attend. You can opt out at any time.</Td>
              <Td>Legitimate interests / Consent</Td>
            </Tr>
            <Tr>
              <Td bold>Outreach contacts</Td>
              <Td>To follow up with you about the church, if you asked us to. We may hold your details even if you have not visited the church. You can ask us to stop contacting you and delete your details at any time by emailing <Mail />.</Td>
              <Td>Consent / Legitimate interests</Td>
            </Tr>
            <Tr>
              <Td bold>Congregation members &amp; regular attendees</Td>
              <Td>Pastoral care, keeping you informed about services and events, and maintaining church community.</Td>
              <Td>Legitimate interests / Consent</Td>
            </Tr>
            <Tr>
              <Td bold>Members</Td>
              <Td>To administer your membership of Kharis Ministries.</Td>
              <Td>Contract / Legitimate interests</Td>
            </Tr>
            <Tr>
              <Td bold>New believers &amp; baptism candidates</Td>
              <Td>To run New Believers workshops and baptisms and keep in touch about sessions. What you share in sessions is pastorally confidential and is not recorded without your consent.</Td>
              <Td>Consent / Legitimate interests</Td>
            </Tr>
            <Tr>
              <Td bold>Testimonies</Td>
              <Td>To share your story in services, on our website and social media, only with your consent.</Td>
              <Td>Consent</Td>
            </Tr>
            <Tr>
              <Td bold>Children &amp; young people</Td>
              <Td>To keep every child safe and well in our care. Health details are only visible to the Safeguarding team and the child’s recorded parents or guardians; other leaders can see that a child is registered but not their health information. We do not share it without a parent’s consent except where the law or safeguarding requires. Where online services are offered to children, we give their data higher protection.</Td>
              <Td>Legitimate interests / Legal obligation / Vital interests; consent for photos</Td>
            </Tr>
            <Tr>
              <Td bold>Safeguarding</Td>
              <Td>To meet our legal and charitable safeguarding duties. We may share records with the police, local authority, the DBS or the Charity Commission where required, without consent if necessary.</Td>
              <Td>Legal obligation / Recognised legitimate interest (safeguarding)</Td>
            </Tr>
            <Tr>
              <Td bold>First aid &amp; welfare</Td>
              <Td>To respond to medical incidents and support wellbeing. Welfare information is kept strictly confidential. We do not operate CCTV; where we hire venues, any CCTV there is run by the venue.</Td>
              <Td>Vital interests / Legitimate interests / Explicit consent</Td>
            </Tr>
            <Tr>
              <Td bold>Event attendees</Td>
              <Td>To organise and communicate about internal events (conferences, workshops) and community outreach. If a third-party booking platform is used, we will tell you when you register.</Td>
              <Td>Contract / Consent; explicit consent for health needs</Td>
            </Tr>
            <Tr>
              <Td bold>Givers</Td>
              <Td>To record and thank you for donations, prepare accounts and reclaim Gift Aid. Online giving is processed by Tithe.ly; we do not store payment card details.</Td>
              <Td>Legal obligation / Legitimate interests</Td>
            </Tr>
            <Tr>
              <Td bold>Photography, video, livestream &amp; audio</Td>
              <Td>For our website, YouTube, social media and church communications. Notices are displayed where filming or streaming takes place, and we tell you where you can sit to avoid being filmed where possible. We always ask for parental consent before publishing images of identifiable children.</Td>
              <Td>Legitimate interests / Consent</Td>
            </Tr>
            <Tr>
              <Td bold>Volunteer applicants &amp; volunteers</Td>
              <Td>To manage applications, check suitability and safely run volunteer teams. Kharis Ministries has no paid roles.</Td>
              <Td>Legitimate interests / Legal obligation</Td>
            </Tr>
            <Tr>
              <Td bold>Couples – marriage &amp; weddings</Td>
              <Td>To arrange ceremonies, meet marriage registration requirements and support couples. Counselling conversations are pastorally confidential and not recorded without consent.</Td>
              <Td>Contract / Legal obligation / Consent</Td>
            </Tr>
            <Tr>
              <Td bold>iKharis account holders</Td>
              <Td>To keep accounts secure, prevent fraud and misuse, and investigate and respond to any data breach.</Td>
              <Td>Legitimate interests</Td>
            </Tr>
            <Tr>
              <Td bold>Volunteers on operational teams</Td>
              <Td>Rotas, team communications and coordination.</Td>
              <Td>Legitimate interests</Td>
            </Tr>
          </tbody>
        </Table>
        <SubHeading>Do you have to give us your information?</SubHeading>
        <p>Most information is optional. However, some is needed for a particular activity. For example, we cannot register a child into our children’s groups without a parent’s contact details and health information, cannot accept a volunteer for a role with children without a DBS check, and cannot claim Gift Aid without a valid declaration. We will tell you when information is required and what happens if you do not provide it.</p>
        <SubHeading>Automated decision-making</SubHeading>
        <p>We do not make decisions about you using only automated processing (with no human involvement) that have a legal or similarly significant effect on you. If this ever changes, we will update this statement and tell you about the safeguards in place, including your right to have a person review the decision.</p>
      </Section>

      <Section title="7. Keeping in touch with you">
        <p>We send news about services, events and church life to members and regular attendees. Where we send you updates by email or text about the church or events, you will have given us your details when expressing an interest in or supporting our work, and we may rely on the charitable purpose soft opt-in introduced by the Data (Use and Access) Act 2025. We will always tell you how to opt out when we collect your details and in the messages we send.</p>
        <p>You can change your preferences or unsubscribe at any time by emailing <Mail />. Messages that are purely practical (for example a rota change or a change to an event you booked) are not marketing and will still be sent.</p>
      </Section>

      <Section title="8. When we share your information">
        <p>We do not sell, rent or trade your personal data. We only share it where the law allows and appropriate safeguards are in place. We may share it with:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li><strong>Other Kharis branches</strong> – where you move or take part in another location’s ministry</li>
          <li><strong>Service providers (data processors)</strong> – who process data on our instructions under a written contract, including Microsoft 365 (email, SharePoint &ldquo;K-Hub&rdquo;), our iKharis member platform (hosted by Cloudflare, with its database held by PlanetScale in the EU, emails sent through Amazon Web Services in London, and photos stored in Cloudflare Images), our website host, Tithe.ly (online giving), event registration tools and our DBS umbrella body</li>
          <li><strong>HMRC</strong> – for Gift Aid claims</li>
          <li><strong>Statutory and safeguarding authorities</strong> – such as the police, local authority children’s or adult services, the DBS and the Charity Commission, where required by law or for safeguarding</li>
          <li><strong>The General Register Office / local registration services</strong> – where required to register a marriage</li>
          <li><strong>Professional advisers</strong> – such as our solicitors, accountants, independent examiners or auditors, and insurers</li>
          <li><strong>Safeguarding advisers and partner organisations</strong> – where necessary for our safeguarding duties or charitable purposes</li>
          <li><strong>Anyone else</strong> – if you ask us to, or the law requires it</li>
        </ul>
      </Section>

      <Section title="9. International transfers">
        <p>Some of our service providers (such as Microsoft, Google and Tithe.ly) may store or access data outside the UK, including in the European Economic Area and the United States. Data in our iKharis member platform is held in the UK and EEA. We may also share limited information with Kharis branches outside the UK where you are involved with them.</p>
        <p>We only transfer personal data outside the UK where:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>the UK Government has approved the destination as providing an adequate level of protection (for example, the EEA, or the US under the UK Extension to the EU-US Data Privacy Framework for certified organisations); or</li>
          <li>we have put appropriate safeguards in place, such as the ICO’s International Data Transfer Agreement (IDTA) or the UK Addendum to the EU Standard Contractual Clauses, after checking the data will be protected to a standard that is not materially lower than in the UK, as required by the Data (Use and Access) Act 2025.</li>
        </ul>
        <p>Some of the countries where we have branches are not on the UK’s approved list. Where that applies, we put an International Data Transfer Agreement or an equivalent safeguard in place before sharing any personal data with that branch. You can ask us for more information about the safeguards we use by contacting <Mail />.</p>
      </Section>

      <Section title="10. How we keep your information safe">
        <p>We use appropriate technical and organisational measures to protect your information against loss, misuse and unauthorised access, including:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>access limited to authorised volunteers and leaders on a need-to-know basis; in iKharis, each permission covers a specific branch, group or department, and children’s health and safeguarding details are only visible to the Safeguarding team and the child’s guardians</li>
          <li>two-step sign-in for everyone in iKharis who can see other people’s information, multi-factor authentication on Microsoft 365, encryption of stored data, and an audit log of who views, changes or exports records</li>
          <li>secure storage and confidential shredding of paper records</li>
          <li>data protection training and a confidentiality agreement for volunteers who handle personal data</li>
          <li>written contracts with service providers</li>
          <li>a team that oversees data protection compliance and keeps records of our processing activities</li>
        </ul>
        <p>If a personal data breach happens that is likely to put people’s rights at risk, we will report it to the Information Commissioner’s Office (ICO) within 72 hours where required, and tell the people affected without undue delay where the risk is high.</p>
      </Section>

      <Section title="11. Our website, cookies and online services">
        <p>When you visit <strong>kharis.org</strong>, our website may collect technical information such as your IP address, browser type, pages visited and the time of your visit, for security and to improve the site. Our website is built on WordPress using Elementor and uses Google Fonts, which may involve your IP address being sent to Google.</p>
        <p>We use cookies and similar technologies. Cookies that are strictly necessary for the site to work, and some low-risk cookies the law now allows without consent (for example, for basic statistics or remembering your settings), may be set automatically – but we will tell you about them and give you an easy way to object. All other cookies, including those set by embedded YouTube videos and social media content, are only used with your consent.</p>
        <p>Our iKharis web and mobile app stores sign-in information in your browser’s local storage or on your device so that you stay signed in. This is strictly necessary to provide the service you have asked for, so it does not need your consent. iKharis does not use any third-party analytics or advertising tools.</p>
        <p>Our website links to and embeds content from YouTube, Facebook, Instagram, TikTok and X (Twitter). These platforms have their own privacy policies and we are not responsible for how they use your data. If you comment on or message us through social media, the platform will also process your data.</p>
        <p>Online gifts are processed by Tithe.ly under its own privacy policy. We receive details of your gift but not your full card details.</p>
      </Section>

      <Section title="12. How long we keep your information">
        <p>We keep personal data only for as long as we need it for the purpose we collected it for, including any period the law requires (for example, Gift Aid records for HMRC and safeguarding records under statutory guidance). When it is no longer needed, we securely delete or anonymise it. You can contact <Mail /> if you have a question about how long we keep a particular type of information.</p>
      </Section>

      <Section title="13. Your rights">
        <p>You have the following rights over your personal data. You can use any of them by contacting <Mail /> or by speaking to a member of our team. There is normally no charge.</p>
        <Table>
          <thead>
            <Tr>
              <Th>Your right</Th>
              <Th>What it means</Th>
            </Tr>
          </thead>
          <tbody>
            <Tr>
              <Td bold>Access</Td>
              <Td>Ask for a copy of the personal data we hold about you and information about how we use it. We will carry out reasonable and proportionate searches to find it.</Td>
            </Tr>
            <Tr>
              <Td bold>Rectification</Td>
              <Td>Ask us to correct inaccurate or incomplete information.</Td>
            </Tr>
            <Tr>
              <Td bold>Erasure</Td>
              <Td>Ask us to delete your data in certain circumstances. Some records, such as safeguarding and Gift Aid records, must be kept by law.</Td>
            </Tr>
            <Tr>
              <Td bold>Restriction</Td>
              <Td>Ask us to pause using your data, for example while we check its accuracy or consider an objection.</Td>
            </Tr>
            <Tr>
              <Td bold>Objection</Td>
              <Td>Object to us using your data where we rely on legitimate interests, for example pastoral follow-up. You can always object to direct marketing and we will stop.</Td>
            </Tr>
            <Tr>
              <Td bold>Data portability</Td>
              <Td>Where we use your data based on consent or a contract and by automated means, ask for it in a commonly used digital format or for it to be sent to another organisation.</Td>
            </Tr>
            <Tr>
              <Td bold>Withdraw consent</Td>
              <Td>Where we rely on your consent, withdraw it at any time. This does not affect anything we did before you withdrew it.</Td>
            </Tr>
            <Tr>
              <Td bold>Automated decisions</Td>
              <Td>Not to be subject to significant decisions made solely by automated means, and to ask for a person to review any such decision (we do not currently make any).</Td>
            </Tr>
          </tbody>
        </Table>
        <p>We will respond within one month. If a request is complex, or you have made several requests, we may extend this by up to two further months and will tell you why. If we need to confirm your identity or need more information to understand your request, the time limit will start once we receive it.</p>
      </Section>

      <Section title="14. How to make a data protection complaint">
        <p>If you are unhappy with how we have used your personal data or handled a request, you have the right to complain to us, and we have a process for dealing with complaints.</p>
        <p><strong>How to complain:</strong> email <Mail /> with &ldquo;Data protection complaint&rdquo; in the subject line, or tell any member of our leadership team, who will pass it on. You do not have to use a particular form or wording.</p>
        <p><strong>What we will do:</strong></p>
        <ul className="list-disc space-y-1 pl-6">
          <li>acknowledge your complaint within 30 days of receiving it</li>
          <li>look into it properly and without undue delay, asking you for more information if needed</li>
          <li>keep you updated on progress</li>
          <li>tell you the outcome and what we have done, or will do, as a result</li>
        </ul>
        <p><strong>Complaining to the ICO:</strong> if you are not satisfied with our response, you can complain to the Information Commissioner’s Office. The ICO will usually expect you to have raised the complaint with us first.</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Website: ico.org.uk/make-a-complaint</li>
          <li>Phone: 0303 123 1113</li>
          <li>Address: Information Commissioner’s Office, Wycliffe House, Water Lane, Wilmslow, Cheshire, SK9 5AF</li>
        </ul>
      </Section>

      <Section title="15. Changes to this statement">
        <p>We review this statement regularly and update it when the law or our activities change. If we make significant changes, we will update this page and let our congregation know through our usual channels. This statement was last updated in November 2026. Previous versions are available on request.</p>
      </Section>

      <Section title="16. Contact us">
        <p>
          <strong>Data Protection Team</strong>
          <br />
          Kharis Ministries
          <br />
          Registered Charity No. 1139291
          <br />
          Email: <Mail />
        </p>
      </Section>

      <p className="border-t border-border pt-4 text-xs text-muted-foreground">
        © 2026 Kharis Ministries · Charity No. 1139291 · kharis.org
      </p>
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

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="pt-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  );
}

function Mail() {
  return (
    <a
      href="mailto:dataprotection@kharis.org"
      className="font-medium text-[#5D3FD3] hover:underline"
    >
      dataprotection@kharis.org
    </a>
  );
}

function Table({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

function Tr({ children }: { children: React.ReactNode }) {
  return <tr className="border-b border-border align-top">{children}</tr>;
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="bg-muted/50 px-3 py-2 text-left font-semibold">{children}</th>
  );
}

function Td({ bold, children }: { bold?: boolean; children: React.ReactNode }) {
  return (
    <td className={`px-3 py-2 ${bold ? 'font-semibold' : ''}`}>{children}</td>
  );
}
