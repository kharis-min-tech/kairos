/**
 * The how-to clips: one flow per thing somebody came to the handbook to do.
 *
 * These are the script. A flow is a list of steps, each with the caption that
 * appears while it runs, and the captions are the whole explanation: the clips
 * are silent, so a step with no caption teaches nothing.
 *
 * Writing the steps
 * -----------------
 *   caption   one short imperative, in the handbook's own words. Keep it under
 *             about sixty characters: the pill is centred over the product and
 *             a second line starts covering what it is pointing at. The runner
 *             holds each caption for roughly its own reading time, so a long
 *             line slows the clip down as well as crowding the frame.
 *   click     a target. `a[href="…"]` for navigation, `#id` for form fields,
 *             `button=Save` for a button by its visible name. Prefer the href
 *             and the id over the label: the label is the thing most likely to
 *             be reworded, and the caption already carries the words.
 *   type      [target, text]. Typed a key at a time, visibly.
 *   date      the app's DateSelect, which `select` cannot drive: its trigger
 *             carries the field id but it opens a calendar of plain buttons.
 *             `date: '#programDate'` takes a day that is open for booking;
 *             `date: ['#programDate', 20]` takes the 20th of the month shown.
 *   select    [target, option]. A number picks the nth option, which is what
 *             you want when the particular branch is not the point. A string
 *             picks it by name. Works on a native <select> and on the app's
 *             own CustomSelect, which is not one.
 *   absent    something that must NOT be on screen when the step ends, for a
 *             step whose `expect` cannot tell "I made this" from "this was
 *             already here". A create that collides leaves the earlier record
 *             in place, so the name check passes while the form sits in red.
 *   expect    something that must appear before the clip goes on. Checked
 *             after the step's action, so it reads as "and then this shows".
 *   url       the address the step must land on. A trailing slash matches a
 *             prefix, for a form that redirects to the record it just made.
 *   hold      extra seconds on screen, for a step whose point is to be looked
 *             at rather than done.
 *
 * Why they submit for real
 * ------------------------
 * Every one of these runs against the local stack from scripts/local-up.ps1
 * and really creates the record. A clip that stops short of the Save button
 * is the one thing a reader cannot check for themselves, and "and then it
 * appears in the list" is the half of the answer they actually wanted.
 *
 * That is also why every flow that creates something ends on an `expect` or a
 * `url`. Without one, a clip whose submit was rejected still finishes, still
 * encodes and still publishes, ending on a form full of red. It happened: the
 * light take of the fellowship flow collided with the dark take's name, and
 * nothing caught it but a viewing.
 *
 * Why this is a function
 * ----------------------
 * The names are generated per take, not per process. Both themes are filmed
 * in one run, and a module that computed one name at import would have the
 * dark take create the record and the light take collide with it. Calling
 * `makeFlows()` for each take is what keeps the two independent.
 *
 * `todo` marks a flow that is planned and not yet written. It is reported as
 * outstanding rather than skipped quietly, so the list below is the whole
 * backlog and there is no second place to look.
 */

/**
 * A dropdown that has no id to aim at.
 *
 * Most of the app's selects sit under a `<Label htmlFor>` and can be targeted
 * by that id. The ones inside a composite field, the meeting schedule's
 * frequency and day among them, share one label between three controls and so
 * have no id of their own. They are closed buttons showing their placeholder,
 * which is the only thing on screen that distinguishes them, and is what a
 * person looking at the form would go by as well.
 */
const TRIGGER = (placeholder) => `button:has-text("${placeholder}")`;

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * Drawn separately, not as fixed pairs.
 *
 * Eighteen whole identities sounded like plenty and was not: every take of
 * every creating flow spends one, both themes are filmed each run, and the
 * email they generate is unique forever. After a dozen runs the pool was
 * thin enough that `adding-a-member` drew a used name on both of its two
 * attempts and failed the take.
 *
 * Eighteen by eighteen is three hundred and twenty four, from the same names,
 * and every combination still reads like a person.
 */
const FIRST = [
  'Grace', 'Samuel', 'Esther', 'Joshua', 'Deborah', 'Caleb',
  'Hannah', 'Isaac', 'Ruth', 'Elijah', 'Naomi', 'Gideon',
  'Abigail', 'Simeon', 'Priscilla', 'Nathaniel', 'Lydia', 'Ezra',
];

const LAST = [
  'Adeyemi', 'Okonkwo', 'Mensah', 'Bankole', 'Nwosu', 'Asante',
  'Oyelaran', 'Boateng', 'Chukwu', 'Danso', 'Eze', 'Appiah',
  'Ogundipe', 'Baffour', 'Uche', 'Quartey', 'Afolayan', 'Owusu',
];

const PLACES = [
  'Peckham', 'Deptford', 'Catford', 'Lewisham', 'Woolwich', 'Stratford',
  'Croydon', 'Tottenham', 'Hackney', 'Dalston', 'Ilford', 'Barking',
];

/**
 * Somebody to type into a form.
 *
 * The app enforces a unique email and a unique phone number, so a fixed
 * identity works exactly once and every take after that films a 409. A
 * counter in the address would solve that and put
 * `grace.adeyemi.170462@example.org` on screen, which is the kind of detail
 * that makes a demonstration look like a test fixture, because it is one. So
 * the whole identity rotates instead.
 *
 * Both halves come from ranges that cannot reach a real person, which matters
 * more than usual for details about to be on a page the public can read:
 * example.org is reserved by RFC 2606, and 07700 900000 to 900999 is Ofcom's
 * reserved range for drama.
 */
function castPerson() {
  const first = pick(FIRST);
  const last = pick(LAST);
  return {
    first,
    last,
    email: `${first}.${last}@example.org`.toLowerCase(),
    phone: `07700 9${String(Math.floor(Math.random() * 1000)).padStart(5, '0')}`,
  };
}

export function makeFlows() {
  const person = castPerson();
  const fellowship = `${pick(PLACES)} K-Group ${String.fromCharCode(65 + Math.floor(Math.random() * 6))}`;

  /**
   * A branch, and an address for it.
   *
   * Same reasoning as castPerson: the branch name has to differ every take or
   * the second one films a collision, and the address has to be unreachable
   * because it ends up on a page the public can read. example.org is reserved
   * by RFC 2606.
   */
  const branch = `Kharis ${pick(PLACES)} ${String.fromCharCode(65 + Math.floor(Math.random() * 6))}`;
  const programme = `${pick(PLACES)} Outreach ${String.fromCharCode(65 + Math.floor(Math.random() * 6))}`;
  const branchEmail = `${branch.replace(/\s+/g, '.').toLowerCase()}@example.org`;

  return [
    /* ─── People ────────────────────────────────────────────────────────── */
    {
      id: 'adding-a-member',
      title: 'Adding a member',
      docs: 'people/members.md',
      section: 'Adding a member',
      steps: [
        {
          goto: '/members',
          caption: 'Open Members and click Add Member',
          click: 'a[href="/members/new"]',
          expect: '#firstName',
        },
        { caption: 'Their name', type: ['#firstName', person.first] },
        { type: ['#lastName', person.last] },
        { caption: 'An email address nobody else is using', type: ['#email', person.email] },
        { caption: 'A phone number. This is how follow-up happens', type: ['#phone', person.phone] },
        { caption: 'Gender and home branch are both required', select: ['#gender', 0] },
        { select: ['#homeBranchId', 0] },
        {
          /**
           * The caption says what the screen says, which took a viewing to
           * get right: saving does not land on the directory, it lands on a
           * confirmation holding a one-time password for the new member. A
           * caption promising the directory would have been the first thing a
           * reader noticed was wrong.
           */
          caption: 'Save, and you get a one-time password to pass on',
          click: 'button[type="submit"]',
          react: 2000,
          scroll: -600,
          // Unique to the confirmation screen, so a rejected submit becomes a
          // failed clip rather than a published one ending on a red form.
          expect: 'text=Temporary Password',
          hold: 2.6,
        },
      ],
    },
    {
      id: 'finding-somebody',
      title: 'Finding somebody',
      docs: 'people/members.md',
      section: 'Finding somebody',
      steps: [
        {
          goto: '/members',
          caption: 'Type any part of a name or email address',
          type: ['input[placeholder*="Search by name"]', 'ade'],
        },
        { caption: 'Search', click: 'button=Search', react: 1400, hold: 1.6 },
        { caption: 'Not sure of the spelling? Narrow the list instead', hold: 0.8 },
        { caption: 'Filter by fellowship, branch or status', click: TRIGGER('All Statuses'), react: 900 },
        { caption: 'Click anybody to open their full record', hold: 2.4 },
      ],
    },

    /* ─── Groups ────────────────────────────────────────────────────────── */
    {
      id: 'creating-a-fellowship',
      title: 'Creating a fellowship',
      docs: 'groups/fellowships.md',
      section: 'Creating a fellowship',
      steps: [
        {
          goto: '/fellowships',
          caption: 'Open Fellowships and click New Fellowship',
          click: 'a[href="/fellowships/new"]',
          expect: '#fellowshipName',
        },
        { caption: 'Name it after where it meets, not who leads it', type: ['#fellowshipName', fellowship] },
        { caption: 'Pick the type. This one cannot be changed later', select: ['#fellowshipType', 0] },
        { select: ['#branchId', 0] },
        { caption: 'A leader can be added now or later', select: ['#leaderId', 0] },
        { caption: 'When it meets', select: [TRIGGER('Frequency...'), 0] },
        { select: [TRIGGER('Day...'), 0] },
        {
          caption: 'Create it, and it appears on the fellowships page',
          click: 'button[type="submit"]',
          react: 2000,
          // The caption makes a promise about the next screen, so the clip has
          // to prove it before it is published.
          expect: `text=${fellowship}`,
          hold: 2.4,
        },
      ],
    },
    {
      id: 'creating-a-department',
      title: 'Creating a department',
      docs: 'groups/departments.md',
      section: 'Creating a department',
      steps: [
        {
          goto: '/departments',
          caption: 'Open Departments and click New Department',
          click: 'a[href="/departments/new"]',
          expect: '#departmentId',
        },
        // Any ministry, not the first one. A branch can only have each
        // ministry once and the form still lists the ones it already has, so
        // picking the top of the list works exactly once per branch.
        { caption: 'Pick the ministry from the catalogue', select: ['#departmentId', { random: true }] },
        { caption: 'Which branch it belongs to', select: ['#branchId', 0] },
        { caption: 'Every department needs a lead', select: ['#leadMemberId', 0] },
        // Index 1, not 0. The form refuses a deputy who is also the lead, and
        // it refuses it quietly enough that the first take simply never
        // submitted: no request in the API log, no error on screen, and a clip
        // that ended on a filled-in form nobody had pressed Save on.
        { caption: 'A deputy is optional but worth having', select: ['#deputyMemberId', 1] },
        /**
         * Filled in because the form will not submit without it, which is a
         * bug rather than a rule.
         *
         * createBranchDepartmentSchema has `description` and `deputyMemberId`
         * as `.optional()` but not `.nullable()`, and the page posts
         * `data.description || null`. So an empty description is a null, a
         * null is rejected, and the API answers 400 on a field the form marks
         * optional. updateBranchDepartmentSchema already has the `.nullable()`
         * that is missing here.
         *
         * Typing one is honest advice anyway, so the clip is not misleading
         * while that stands. When it is fixed, this step can stay or go
         * without changing what the clip teaches.
         */
        {
          caption: 'Say what the ministry is for',
          type: ['#description', 'Sound, lighting and live stream for every service.'],
        },
        {
          caption: 'Create it, and it joins the ministry list',
          click: 'button[type="submit"]',
          react: 2000,
          url: '/departments',
          hold: 2.4,
        },
      ],
    },

    /* ─── Services ──────────────────────────────────────────────────────── */
    {
      id: 'recording-a-service',
      title: 'Recording a service',
      docs: 'services/taking-attendance.md',
      section: 'Recording a service',
      steps: [
        {
          goto: '/attendance',
          caption: 'Open Attendance and start a new service',
          click: 'a[href="/attendance/new"]',
          react: 1600,
        },
        { caption: 'Say which service it was and when', hold: 2.6 },
        { caption: 'Save it, then check people in against it', hold: 2.4 },
      ],
      /**
       * Films, but is not embedded in the page yet.
       *
       * The last two steps only hold on the form with a caption over it: the
       * fields are not mapped, so the clip never actually records a service.
       * That is a tour, not a how-to, and the handbook already has a
       * screenshot doing the same job better. It stays here, and stays shot,
       * so that finishing it is an edit to these two steps rather than a new
       * flow written from nothing.
       */
      draft: true,
      todo: 'the /attendance/new fields are not mapped yet; the last two steps only hold',
    },

    /* ─── Outreach ──────────────────────────────────────────────────────── */
    {
      id: 'capturing-a-soul',
      title: 'Capturing a soul',
      docs: 'outreach/souls-pipeline.md',
      section: 'Capturing a soul',
      steps: [
        {
          goto: '/souls/capture',
          caption: 'Capture somebody the moment you meet them',
          expect: '#firstName',
          hold: 1.2,
        },
        { caption: 'A name and a phone number is enough to start', type: ['#firstName', person.first] },
        { type: ['#lastName', person.last] },
        { caption: 'The phone number is the field that really matters', type: ['#phone', person.phone] },
        { caption: 'Say which outreach they came from', select: ['#outreachId', 0] },
        {
          caption: 'Save, and their record opens, ready for follow-up',
          click: 'button[type="submit"]',
          react: 2000,
          // Not a link to /souls: the sidebar carries one of those on every
          // page, including the form this step is leaving. The capture
          // redirects to the new record, so the id in the address is the proof.
          url: '/souls/',
          hold: 2.4,
        },
      ],
    },

    /* ─── Planned ─────────────────────────────────────────────────────────
     * Written once the six above are proved. Each is a section that already
     * exists in the handbook and already tells somebody to click something.
     */
    {
      id: 'approving-a-sign-up',
      title: 'Approving a sign-up',
      docs: 'people/approvals.md',
      section: 'Deciding on somebody',
      // The queue is reached from Members rather than the sidebar, which is
      // the bit people miss, so the clip starts there and takes the badge.
      steps: [
        {
          goto: '/members',
          caption: 'The queue lives behind the badge on Members',
          click: 'a[href="/members/approval"]',
          expect: 'button=Approve',
        },
        { caption: 'Everyone here has signed up and is waiting', hold: 2.2 },
        { caption: 'Open somebody first if you need to check who they are', hold: 2.0 },
        {
          caption: 'Approve, and they can sign in',
          click: 'button=Approve',
          react: 1800,
          hold: 2.4,
        },
      ],
    },
    {
      id: 'giving-someone-a-role',
      title: 'Giving someone a role',
      docs: 'people/roles-and-access.md',
      section: 'Giving someone a role',
      /**
       * Clicks through to the roles page rather than naming a branch id, which
       * no flow can know. /admin/branches/new sits under the same path and is
       * excluded, or the run ends up filming the create-branch form.
       *
       * The member comes from the picker at random, deliberately: this grant
       * is real, and each take should land on somebody different rather than
       * piling a second identical grant on one person.
       */
      steps: [
        {
          goto: '/admin/branches',
          caption: 'Authority is granted per branch, not per person globally',
          click: 'a[href^="/admin/branches/"]:not([href$="/new"])',
          expect: 'button=Manage Admins',
        },
        { caption: 'Open the branch’s admin list', click: 'button=Manage Admins', expect: 'button=Assign Admin' },
        { caption: 'Add somebody to it', click: 'button=Assign Admin', expect: '#assign-member' },
        { caption: 'Pick the member who is taking it on', select: ['#assign-member', { random: true }] },
        {
          caption: 'Assign, and their access changes immediately',
          click: 'button=Assign',
          react: 2400,
          /**
           * Weaker proof than it looks, and known to be.
           *
           * The dialog closing says the dialog closed, not that a grant was
           * made: the dark take passed this and added nobody, ending on the
           * same two admins the light take left. Shoot one theme at a time
           * and check the admin list grew, until there is a check that can
           * tell a new row from a re-assignment of somebody already there.
           */
          absent: 'text=Select a member',
          hold: 2.6,
        },
      ],
    },
    {
      id: 'checking-people-in',
      title: 'Checking people in',
      docs: 'services/taking-attendance.md',
      section: 'Checking people in',
      /**
       * Opens whichever service is listed first rather than naming an id, so
       * the flow keeps working against any target. The :not() clauses exclude
       * /attendance/new, /reports and /check-in, which sit under the same
       * path and would otherwise be picked up as if they were services.
       */
      steps: [
        {
          goto: '/attendance',
          caption: 'Open the service you are taking the register for',
          click: 'a[href^="/attendance/"]:not([href$="/new"]):not([href$="/reports"]):not([href$="/check-in"])',
          expect: 'placeholder=roster',
          hold: 2.2,
        },
        { caption: 'The branch roster is already here, nobody types a list', hold: 2.6 },
        { caption: 'Mark somebody present as they arrive', click: 'button=Present', react: 900 },
        { caption: 'Late and Virtual count too, and stay separate in the figures', hold: 2.8 },
        {
          caption: 'Save once at the end',
          click: 'button=Save attendance',
          react: 2400,
          hold: 2.4,
        },
      ],
    },
    {
      id: 'self-check-in',
      title: 'Letting members check themselves in',
      docs: 'services/taking-attendance.md',
      section: 'Letting members check themselves in',
      // Writes nothing, which is why it is the safe one to shoot against a
      // deployment. It is also an edge-runtime page, so localhost cannot serve
      // it at all and this clip can only be made against a real target.
      steps: [
        { goto: '/attendance/check-in', caption: 'This is what a member sees on their own phone', hold: 2.6 },
        { caption: 'No register, no queue at the door', hold: 2.4 },
        { caption: 'They scan the code on the screen and they are counted', hold: 2.8 },
      ],
    },
    {
      id: 'adding-a-branch',
      title: 'Adding a branch',
      docs: 'your-church/branches.md',
      section: 'Adding a branch',
      steps: [
        {
          goto: '/admin/branches',
          caption: 'Open Branches and click New Branch',
          click: 'a[href="/admin/branches/new"]',
          expect: '#branchName',
        },
        { caption: 'Name it after the place it meets', type: ['#branchName', branch] },
        // Every control on this form is either a plain input or a CustomSelect
        // carrying its own id, so all of them can be aimed at directly. The
        // programme form is not like this: its date is a DateSelect composite.
        { caption: 'Main or satellite', select: ['#branchType', 0] },
        { caption: 'Which region it sits under', select: ['#regionId', 0] },
        { caption: 'A contact address for the branch', type: ['#email', branchEmail] },
        { type: ['#phone', person.phone] },
        {
          caption: 'Create it, and it joins the branch list',
          click: 'button=Create Branch',
          react: 2000,
          url: '/admin/branches',
          // The form redirects to the list, so the new name proves the submit
          // was accepted rather than silently rejected.
          expect: `text=${branch}`,
          hold: 2.4,
        },
      ],
    },
    {
      id: 'adding-a-region',
      title: 'Adding a region',
      docs: 'your-church/regions.md',
      section: 'Adding one',
      /**
       * A region is unique per country, so the two takes of a run collide: the
       * dark one tries to create what the light one just made. Shot one theme
       * at a time until that is solved, and the pair below has to be a country
       * with no region yet, so it changes once this has been run.
       */
      steps: [
        { goto: '/admin/regions', caption: 'Regions group branches by where they are', click: 'button=+ New Region', expect: '#regionName' },
        { caption: 'Pick the continent first', select: ['#regionName', 'Europe'] },
        // Any country, not a fixed one: a region is unique per country, so a
        // named country works once and collides on every run after it.
        { caption: 'The countries narrow to that continent', select: ['#country', { random: true }] },
        {
          caption: 'Create it, and branches can be filed under it',
          click: 'button=Create Region',
          react: 2200,
          // `absent`, not `expect`. There is no name to wait for that this
          // attempt definitely created, but there is one that means it did
          // not: the collision message. The first version expected the
          // country name, which the colliding record already satisfied, and
          // published a clip ending in red.
          absent: 'text=A region already exists',
          hold: 2.4,
        },
      ],
    },
    {
      id: 'working-the-queues',
      title: 'Working the follow-up queues',
      docs: 'growing/follow-ups.md',
      section: 'The three queues',
      // Covers the queues, not the logging. Logging happens on a member's own
      // record, which is an edge-runtime page and so cannot be filmed against
      // localhost; see logging-a-follow-up below.
      steps: [
        { goto: '/follow-ups', caption: 'Three queues, because they are three different jobs', hold: 2.6 },
        // `text=` rather than a bare string: locate() treats anything without
        // a prefix as a CSS selector, so "First-timers" matched nothing. These
        // are TabsTriggers, which are not buttons by role either.
        { caption: 'First-timers: somebody visited and nobody has rung yet', click: 'text=First-timers', react: 1100, hold: 2.2 },
        { caption: 'No group: they are in, but in nothing', click: 'text=No group', react: 1100, hold: 2.2 },
        { caption: 'Due: a follow-up was promised and the date has passed', click: 'text=Due', react: 1100, hold: 2.4 },
        { caption: 'Open anybody to log what happened', hold: 2.2 },
      ],
    },
    {
      id: 'logging-a-follow-up',
      title: 'Logging a follow-up',
      docs: 'growing/follow-ups.md',
      section: 'Logging a follow-up',
      /**
       * In a fellowship, not on the member. /members/[id] shows the combined
       * history and offers no way to add to it, and /follow-ups is the queue
       * that working-the-queues already covers. The form lives behind the
       * Follow-ups tab of a fellowship, which is where the pastoral contact
       * actually happens.
       *
       * A contact needs a member, at least one method and an answer to
       * whether they were reached; leave any of the three out and the form
       * refuses in place.
       */
      steps: [
        {
          goto: '/fellowships',
          caption: 'Follow-ups belong to the group doing the caring',
          click: 'a[href^="/fellowships/"]:not([href$="/new"])',
          expect: 'button:has-text("Followups")',
        },
        { caption: 'Open the follow-up record', click: 'button:has-text("Followups")', expect: 'button:has-text("Log Followup")' },
        { caption: 'Start a new one', click: 'button:has-text("Log Followup")', expect: '#fellowship-fu-member' },
        { caption: 'Who was contacted', select: ['#fellowship-fu-member', { random: true }] },
        { caption: 'How you reached out', click: 'button:text-is("WhatsApp")', react: 600 },
        { caption: 'And whether you actually got hold of them', click: 'button:text-is("Yes")', react: 600 },
        { caption: 'What came of it, for whoever picks this up next', type: ['#fellowship-fu-notes', 'Spoke on Sunday evening. Settling in well, asked about joining the choir.'] },
        {
          caption: 'Save, and it joins their pastoral history',
          click: 'button:has-text("Save follow-up")',
          react: 2400,
          // The form stays open and complains when validation fails, so its
          // own submit button going away is the signal it went through.
          absent: 'button:has-text("Save follow-up")',
          hold: 2.6,
        },
      ],
    },
    {
      id: 'moving-a-new-believer-along',
      title: 'Moving somebody along the pipeline',
      docs: 'growing/new-believers.md',
      section: 'Moving somebody along',
      /**
       * The drag is the subject; the register is a precondition the prose has
       * to carry. Saving the feedback modal sets sessionCompletedAt, and the
       * API refuses that unless the student already has an attendance row for
       * the stage they are leaving, so a teacher takes the register first.
       *
       * Filming that half does not survive a second run: "Mark all present"
       * disables once a session's register is saved, so the step passes once
       * and then times out for good. It belongs in the page's text, next to
       * this clip, not inside it.
       */
      steps: [
        { goto: '/new-believers', caption: 'Everyone enrolled, by where they have got to', hold: 2.8 },
        { caption: 'Each column is a session in the course', hold: 2.4 },
        {
          caption: 'Drag somebody into the session they are starting',
          drag: ['[aria-roledescription="draggable"]', 'h3:has-text("Session 2")'],
          react: 2200,
          expect: 'text=Session Feedback Required',
          hold: 2.4,
        },
        {
          caption: 'Nobody advances without a note on how they got on',
          type: ['placeholder=How did the session go', 'Engaged well and asked good questions. Ready for Session 2.'],
        },
        {
          caption: 'Confirm, and the move is saved with the feedback attached',
          click: 'button:has-text("Confirm Move")',
          react: 2400,
          absent: 'text=Session Feedback Required',
          hold: 2.6,
        },
      ],
    },
    {
      id: 'admitting-to-a-cohort',
      title: 'Admitting somebody to a cohort',
      docs: 'growing/membership-classes.md',
      section: 'Enrolment is not self-service',
      /**
       * The whole point of the section: nobody puts themselves in a class.
       * They express interest, they wait in the pool, and an admin decides
       * who goes into which intake.
       *
       * The admit bar does not exist until somebody is ticked, so the tick
       * has to come before any attempt to reach the cohort picker.
       */
      steps: [
        { goto: '/membership/interest', caption: 'People who have asked to join a class', hold: 2.8 },
        { caption: 'Nobody enters a cohort on their own', hold: 2.4 },
        { caption: 'Pick who goes into the next intake', click: 'input[type="checkbox"]', react: 1100 },
        { caption: 'Choose the cohort they are joining', select: [TRIGGER('Admit into'), 0] },
        {
          caption: 'Admit them, and they move out of the pool',
          click: 'button:text-is("Admit")',
          react: 2600,
          absent: 'text=selected',
          hold: 2.6,
        },
      ],
    },
    { id: 'raising-a-concern', title: 'Raising a concern', docs: 'care/concerns.md', section: 'Raising one', steps: [], todo: 'not a broken route. /concerns is an edge-runtime page, same as self-check-in: fine on staging, unserveable on localhost' },
    {
      id: 'setting-up-a-programme',
      title: 'Setting up an outreach programme',
      docs: 'outreach/programmes.md',
      section: 'Setting up a programme',
      // Unblocked by the `date` verb. The form refuses a date in the past, so
      // the verb's default (a day that is open for booking) is the right one
      // here: naming a fixed day would expire.
      steps: [
        {
          goto: '/outreach/programs/new',
          caption: 'Name it after the outreach, not the date',
          type: ['#programName', programme],
        },
        // By name, not index 0. The API refuses a programme for a branch that
        // is not your own ("You can only create programs for your own branch",
        // 403) and the list is alphabetical, so index 0 is Accra while the
        // capture account is London. The 403 logs the session out, the page
        // redirects, and the failure then looks like a missing submit button.
        { caption: 'Which branch is running it', select: ['#branchId', 'Kharis London Central'] },
        { caption: 'When it happens', date: '#programDate' },
        { caption: 'Where to meet', type: ['#location', 'Peckham High Street'] },
        {
          caption: 'Create it, and workers can start signing up',
          // `button[type="submit"]`, not `button=Create Program`. The name
          // match times out on this form the way it does not on the fellowship
          // one, and the submit attribute is what the other creating flows
          // already use successfully.
          click: 'button[type="submit"]',
          react: 2400,
          url: '/outreach/programs/',
          expect: `text=${programme}`,
          hold: 2.4,
        },
      ],
    },
    {
      id: 'filling-in-a-form',
      title: 'Filling in a form',
      docs: 'your-account/forms.md',
      section: 'Filling one in',
      // The form types are first_time_visitor, altar_call, baptism and
      // testimony. The visitor one is the one a reader is most likely to meet,
      // and the only identity it writes is the invented person below.
      steps: [
        {
          goto: '/forms',
          caption: 'Pick the form you need',
          click: 'a[href="/forms/first_time_visitor"]',
          expect: '#firstName',
        },
        { caption: 'Who they are', type: ['#firstName', person.first] },
        { type: ['#lastName', person.last] },
        // Required, and the only field that blocks the submit. Left out, the
        // button stays enabled, the click lands and the form simply refuses
        // in place — which reads as a working clip until you check whether a
        // submission actually arrived.
        { caption: 'Date of birth is the one field the form insists on', date: ['button=Select date', 1990] },
        { caption: 'How to reach them afterwards', type: ['#email', person.email] },
        { type: ['#phone', person.phone] },
        { caption: 'Where they came from matters for the follow-up', type: ['#howDidYouHear', 'Invited by a friend'] },
        /**
         * Not optional, and not decoration: the submit button is disabled
         * until this is ticked, so a flow that skipped it sat clicking a dead
         * control until the step timed out. Worth filming for its own sake —
         * a reader who misses it will think the form is broken.
         */
        {
          caption: 'The person has to agree to how their details are held',
          click: 'label:has(#consent-helper) input[type="checkbox"]',
          react: 700,
        },
        {
          caption: 'Submit, and it reaches the branch team',
          click: 'button[type="submit"]',
          react: 2400,
          // Proof, because this step had none and the clip passed twice while
          // nothing was ever submitted: a refused form leaves its complaint
          // on screen, so the absence of one is what distinguishes a send
          // from a click that went nowhere.
          absent: 'text=is required',
          hold: 2.6,
        },
      ],
    },
    {
      id: 'reading-the-dashboard',
      title: 'Reading your dashboard',
      docs: 'insights/dashboard.md',
      section: 'The figures across the top',
      // Creates nothing, so it is the one flow that can be re-shot freely and
      // the one with no submit to prove. The captions carry all of it.
      steps: [
        // No clicks. The branch picker looked like the obvious thing to point
        // at and is not there: it returns null unless you administer two or
        // more branches, and the seeded admin has one. A reading flow that
        // depends on a conditional control fails on exactly the machine where
        // nobody is watching.
        { goto: '/dashboard', caption: 'Everything here is your branch only', hold: 2.4 },
        { caption: 'The figures across the top are this week against last', hold: 2.8 },
        { caption: 'Scroll for attendance, growth and who has gone quiet', scroll: 520, hold: 3.0 },
        { caption: 'Anything with a number is a link into the full list', hold: 2.6 },
      ],
    },
    {
      id: 'exporting-a-report',
      title: 'Getting the data out',
      docs: 'insights/reports.md',
      section: 'Exporting',
      // Deliberately on Members, not Reports. The reports page has no export;
      // the docs used to say it did, and this clip is the correction made
      // visible: you narrow a list, then take that list.
      steps: [
        { goto: '/members', caption: 'Exports come from the list, not the reports page', hold: 2.2 },
        { caption: 'Narrow it first. You export what the filters left', click: TRIGGER('All Statuses'), react: 900 },
        { caption: 'Then take the list as a spreadsheet', click: 'button=Export CSV', react: 2200, hold: 2.6 },
      ],
    },
    { id: 'two-step-sign-in', title: 'Setting up two-step sign-in', docs: 'start-here/signing-in.md', section: 'Setting up two-step sign-in', steps: [], todo: 'enrolment needs an authenticator; may have to be staged' },
  ];
}

/** A listing, for reporting and for the docs report. Never used to drive a
 *  take: a take calls makeFlows so it gets names of its own. */
export const flows = makeFlows();
export const ready = flows.filter((f) => f.steps.length > 0);
export const planned = flows.filter((f) => f.steps.length === 0);
