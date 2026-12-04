<script setup lang="ts">
/**
 * The home page.
 *
 * This replaces VitePress's stock `features:` grid, which rendered six
 * identical grey rectangles each topped with a 56px black glyph. The icons
 * were drawn on a 24px canvas at 2px stroke, so scaling them up gave an
 * effective stroke near 5px: heavier than the headings underneath them, which
 * put the hierarchy upside down. Six equal boxes in a 3x2 grid is also the
 * single most recognisable "documentation template" shape there is.
 *
 * What replaces it answers the question people actually arrive with, which is
 * not "what features exist" but "where do I start". So the first thing on the
 * page sorts readers by what they do in the church, and the second is a list
 * of the tasks they most often come here for.
 *
 * Icons are inline rather than <img> so their stroke weight and colour are
 * controlled here, at the size they are actually drawn.
 */

const audiences = [
  {
    kicker: 'I use iKharis',
    title: 'I am a member',
    details: 'Find your fellowship, check yourself in on Sunday, submit a form, and see your own attendance.',
    link: '/start-here/what-you-can-do#if-you-are-a-member',
  },
  {
    kicker: 'I run a group',
    title: 'I lead a fellowship or department',
    details: 'Manage your roster, approve requests to join, record meetings, build a rota, and log follow-ups.',
    link: '/start-here/what-you-can-do#if-you-lead-a-group',
  },
  {
    kicker: 'I run the branch',
    title: 'I administer a branch',
    details: 'Approve new sign-ups, manage members, give people access, and read the branch reports.',
    link: '/start-here/what-you-can-do#if-you-administer-a-branch',
  },
]

const tasks = [
  { title: 'Add a member', link: '/people/members#adding-a-member', icon: 'userPlus' },
  { title: 'Approve a new sign-up', link: '/people/approvals', icon: 'shieldCheck' },
  { title: 'Take the register', link: '/services/taking-attendance#checking-people-in', icon: 'calendarCheck' },
  { title: 'Set up self check-in', link: '/services/taking-attendance#letting-members-check-themselves-in', icon: 'qrCode' },
  { title: 'Start a fellowship', link: '/groups/fellowships#creating-a-fellowship', icon: 'heart' },
  { title: 'Build a rota', link: '/groups/departments#building-a-rota', icon: 'calendarRange' },
  { title: 'Capture a soul', link: '/outreach/souls-pipeline', icon: 'sparkles' },
  { title: 'Give someone access', link: '/people/roles-and-access#giving-someone-a-role', icon: 'keyRound' },
]

const areas = [
  { title: 'People', details: 'Members, approvals, access', link: '/people/members' },
  { title: 'Services', details: 'Attendance and check-in', link: '/services/taking-attendance' },
  { title: 'Groups', details: 'Fellowships and departments', link: '/groups/fellowships' },
  { title: 'Growing people', details: 'New believers, membership, follow-ups', link: '/growing/new-believers' },
  { title: 'Outreach', details: 'Programmes, souls, conversions', link: '/outreach/programmes' },
  { title: 'Care', details: 'Welfare and safeguarding concerns', link: '/care/concerns' },
  { title: 'Insights', details: 'Reports, growth, church health', link: '/insights/reports' },
  { title: 'Your church', details: 'Branches, regions, settings', link: '/your-church/branches' },
]

/**
 * The icons, lifted from lucide so the handbook draws a feature with the same
 * glyph the app draws it with.
 *
 * These were hand-approximated before, and the approximations were wrong in a
 * way that mattered: the register showed a clipboard, which is the app's icon
 * for *My Attendance*, not for taking a register; approving showed a bare
 * tick where the app uses a shield; and the soul was an eight-spoke asterisk
 * rather than lucide's sparkle. Somebody matching this page against the
 * screen would have been quietly misdirected three times out of eight.
 *
 * Which glyph belongs to which feature is taken from the app itself:
 *
 *   userPlus       "Add first-time visitor", "Add child"
 *   shieldCheck    Pending Approvals
 *   calendarCheck  Attendance
 *   qrCode         the "Show self-check-in QR" button
 *   heart          Fellowships
 *   calendarRange  the department rota tab
 *   sparkles       Souls Pipeline
 *   keyRound       credentials and access
 *
 * Geometry is copied verbatim from lucide-react 0.577, the version the app
 * runs, with only the React `key` props dropped. Nodes are kept as
 * [tag, attributes] because lucide draws with circles, rects and lines as
 * well as paths, and flattening those to path data by hand is how the last
 * set drifted. Regenerate from node_modules/lucide-react rather than editing
 * by eye.
 */
type IconNode = [string, Record<string, string>][]

const icons: Record<string, IconNode> = {
  userPlus: [["path",{"d":"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"}],["circle",{"cx":"9","cy":"7","r":"4"}],["line",{"x1":"19","x2":"19","y1":"8","y2":"14"}],["line",{"x1":"22","x2":"16","y1":"11","y2":"11"}]],
  shieldCheck: [["path",{"d":"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"}],["path",{"d":"m9 12 2 2 4-4"}]],
  calendarCheck: [["path",{"d":"M8 2v4"}],["path",{"d":"M16 2v4"}],["rect",{"width":"18","height":"18","x":"3","y":"4","rx":"2"}],["path",{"d":"M3 10h18"}],["path",{"d":"m9 16 2 2 4-4"}]],
  qrCode: [["rect",{"width":"5","height":"5","x":"3","y":"3","rx":"1"}],["rect",{"width":"5","height":"5","x":"16","y":"3","rx":"1"}],["rect",{"width":"5","height":"5","x":"3","y":"16","rx":"1"}],["path",{"d":"M21 16h-3a2 2 0 0 0-2 2v3"}],["path",{"d":"M21 21v.01"}],["path",{"d":"M12 7v3a2 2 0 0 1-2 2H7"}],["path",{"d":"M3 12h.01"}],["path",{"d":"M12 3h.01"}],["path",{"d":"M12 16v.01"}],["path",{"d":"M16 12h1"}],["path",{"d":"M21 12v.01"}],["path",{"d":"M12 21v-1"}]],
  heart: [["path",{"d":"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"}]],
  calendarRange: [["rect",{"width":"18","height":"18","x":"3","y":"4","rx":"2"}],["path",{"d":"M16 2v4"}],["path",{"d":"M3 10h18"}],["path",{"d":"M8 2v4"}],["path",{"d":"M17 14h-6"}],["path",{"d":"M13 18H7"}],["path",{"d":"M7 14h.01"}],["path",{"d":"M17 18h.01"}]],
  sparkles: [["path",{"d":"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"}],["path",{"d":"M20 2v4"}],["path",{"d":"M22 4h-4"}],["circle",{"cx":"4","cy":"20","r":"2"}]],
  keyRound: [["path",{"d":"M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"}],["circle",{"cx":"16.5","cy":"7.5","r":".5","fill":"currentColor"}]],
  arrow: [["path",{"d":"M5 12h14"}],["path",{"d":"m12 5 7 7-7 7"}]],
}
</script>

<template>
  <div class="home-sections">
    <section class="band">
      <h2 class="band-title">Start where you are</h2>
      <p class="band-sub">iKharis looks different depending on what you do in the church. Pick the one that sounds like you.</p>

      <div class="audience-grid">
        <a v-for="a in audiences" :key="a.title" :href="a.link" class="audience">
          <span class="kicker">{{ a.kicker }}</span>
          <h3>{{ a.title }}</h3>
          <p>{{ a.details }}</p>
          <span class="go">
            What you can do
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <component v-for="(n, i) in icons.arrow" :key="i" :is="n[0]" v-bind="n[1]" />
            </svg>
          </span>
        </a>
      </div>
    </section>

    <section class="band">
      <h2 class="band-title">Common things people come here for</h2>
      <div class="task-grid">
        <a v-for="t in tasks" :key="t.title" :href="t.link" class="task">
          <span class="task-icon">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <component v-for="(n, i) in icons[t.icon]" :key="i" :is="n[0]" v-bind="n[1]" />
            </svg>
          </span>
          <span class="task-title">{{ t.title }}</span>
        </a>
      </div>
    </section>

    <section class="band">
      <h2 class="band-title">Or browse by area</h2>
      <div class="area-grid">
        <a v-for="a in areas" :key="a.title" :href="a.link" class="area">
          <strong>{{ a.title }}</strong>
          <span>{{ a.details }}</span>
        </a>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-sections {
  max-width: 1152px;
  margin: 0 auto;
  padding: 0 24px 96px;
}

.band { margin-top: 72px; }
.band-title {
  font-size: 1.9rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  margin-bottom: 8px;
}
.band-sub {
  font-size: 1.05rem;
  color: var(--vp-c-text-2);
  margin-bottom: 28px;
  max-width: 640px;
}

/* ── Audience cards ─────────────────────────────────────────────────────── */
/* These carried a coloured strip along the top edge, one hue each. It was
   doing decoration rather than work: the kicker above each heading already
   tells you which card is yours, and three competing accents on one row read
   as a template. The cards are told apart by what they say. */
.audience-grid {
  display: grid;
  gap: 18px;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
}
.audience {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 28px 26px 24px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  text-decoration: none;
  overflow: hidden;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.audience:hover {
  transform: translateY(-3px);
  border-color: transparent;
  box-shadow: 0 12px 32px rgba(93, 63, 211, 0.14), 0 2px 8px rgba(0, 0, 0, 0.05);
}
.kicker {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--vp-c-text-3);
}
.audience h3 {
  margin: 10px 0 8px;
  font-size: 1.3rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--vp-c-text-1);
  line-height: 1.25;
}
.audience p {
  font-size: 0.95rem;
  line-height: 1.6;
  color: var(--vp-c-text-2);
  margin: 0 0 20px;
  flex: 1;
}
.go {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--vp-c-brand-1);
}
.audience:hover .go svg { transform: translateX(3px); }
.go svg { transition: transform 0.18s ease; }

/* ── Task chips ─────────────────────────────────────────────────────────── */
/* 20px icon inside a 38px tinted square. The old grid drew 56px glyphs at a
   stroke heavier than the titles beside them. */
.task-grid {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fill, minmax(248px, 1fr));
}
.task {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 11px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  text-decoration: none;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.task:hover { border-color: var(--vp-c-brand-1); background: var(--vp-c-bg-soft); }
.task-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 10px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}
.task-title {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--vp-c-text-1);
  line-height: 1.3;
}

/* ── Area list ──────────────────────────────────────────────────────────── */
.area-grid {
  display: grid;
  gap: 0;
  grid-template-columns: repeat(auto-fill, minmax(268px, 1fr));
  border: 1px solid var(--vp-c-border);
  border-radius: 14px;
  overflow: hidden;
}
.area {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 18px 20px;
  text-decoration: none;
  border-right: 1px solid var(--vp-c-divider);
  border-bottom: 1px solid var(--vp-c-divider);
  transition: background 0.15s ease;
}
.area:hover { background: var(--vp-c-bg-soft); }
.area strong { font-size: 1rem; font-weight: 700; color: var(--vp-c-text-1); }
.area span { font-size: 0.875rem; color: var(--vp-c-text-3); }

@media (max-width: 640px) {
  .home-sections { padding: 0 20px 64px; }
  .band { margin-top: 52px; }
  .band-title { font-size: 1.55rem; }
}
</style>
