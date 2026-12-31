import { defineConfig } from 'vitepress';
import { asset } from './assets';

/**
 * Where the app itself lives.
 *
 * Only used for the policy links in the footer, which must resolve to the
 * live documents rather than to a copy kept here. This is still the codename
 * host: when the app moves to its own domain at rollout, this one line is the
 * whole change.
 */
const APP_ORIGIN = 'https://ikharis.kharis.org';

/**
 * The sidebar is the table of contents for a handbook, not an index of the
 * product's screens.
 *
 * It used to mirror the app: a "Platform" group with seventeen entries, one
 * per page in the dashboard, plus separate "Church Management" and "Analytics"
 * groups that covered several of the same topics again. Attendance appeared in
 * three places. Somebody asking "how do I take the register on Sunday" had
 * three plausible pages and no way to choose between them.
 *
 * Now each group answers a thing somebody came here to do, and each topic
 * lives in exactly one place.
 */
const sidebar = [
  {
    text: 'Start here',
    items: [
      { text: 'What iKharis is', link: '/start-here/what-is-ikharis' },
      { text: 'Signing in', link: '/start-here/signing-in' },
      { text: 'Finding your way around', link: '/start-here/finding-your-way-around' },
      { text: 'How iKharis is organised', link: '/start-here/how-ikharis-is-organised' },
      { text: 'What you can do', link: '/start-here/what-you-can-do' },
    ],
  },
  {
    text: 'People',
    items: [
      { text: 'Members', link: '/people/members' },
      { text: 'Approving new sign-ups', link: '/people/approvals' },
      { text: 'Roles and access', link: '/people/roles-and-access' },
      { text: "A member's journey", link: '/people/member-journey' },
    ],
  },
  {
    text: 'Services',
    items: [{ text: 'Taking attendance', link: '/services/taking-attendance' }],
  },
  {
    text: 'Groups',
    items: [
      { text: 'Fellowships', link: '/groups/fellowships' },
      { text: 'Departments', link: '/groups/departments' },
    ],
  },
  {
    text: 'Growing people',
    items: [
      { text: 'New believers', link: '/growing/new-believers' },
      { text: 'Membership classes', link: '/growing/membership-classes' },
      { text: 'Follow-ups', link: '/growing/follow-ups' },
    ],
  },
  {
    text: 'Outreach',
    items: [
      { text: 'Outreach programmes', link: '/outreach/programmes' },
      { text: 'Souls pipeline', link: '/outreach/souls-pipeline' },
      { text: 'Conversions', link: '/outreach/conversions' },
    ],
  },
  {
    text: 'Care and safeguarding',
    items: [{ text: 'Concerns', link: '/care/concerns' }],
  },
  {
    text: 'Insights',
    items: [
      { text: 'Your dashboard', link: '/insights/dashboard' },
      { text: 'Reports', link: '/insights/reports' },
      { text: 'Attendance reports', link: '/insights/attendance-reports' },
      { text: 'Growth', link: '/insights/growth' },
      { text: 'Church health', link: '/insights/church-health' },
      { text: 'Engagement', link: '/insights/engagement' },
    ],
  },
  {
    text: 'Your church',
    items: [
      { text: 'Setting up your church', link: '/your-church/setting-up' },
      { text: 'Branches', link: '/your-church/branches' },
      { text: 'Regions', link: '/your-church/regions' },
      { text: 'Settings', link: '/your-church/settings' },
    ],
  },
  {
    text: 'Your account',
    items: [
      { text: 'Your profile', link: '/your-account/profile' },
      { text: 'Forms', link: '/your-account/forms' },
    ],
  },
  {
    text: 'Help',
    items: [
      { text: 'Common questions', link: '/help/faq' },
    ],
  },
];

export default defineConfig({
  lang: 'en-GB',
  title: 'iKharis',
  description: 'How to use iKharis.',
  base: '/',
  ignoreDeadLinks: [/^http:\/\/localhost/],

  /**
   * Screenshots are rewritten to the asset bucket as the page is compiled.
   *
   * The pages go on writing `![…](/screenshots/members.png)`, which is the
   * only spelling an author should have to know, and the hashed bucket key is
   * substituted here. Fifty-eight references across twenty-five pages, none
   * of which had to change.
   *
   * This belongs in the markdown renderer rather than in `transformHtml`.
   * VitePress compiles each page into a Vue component and hydrates it in the
   * browser, so an HTML rewrite applied after rendering holds only until the
   * first client-side navigation, at which point Vue re-renders from the
   * component and puts the original path back. Rewriting the token bakes the
   * URL into the component itself, which is true in both passes.
   */
  markdown: {
    config: (md) => {
      const renderImage = md.renderer.rules.image;
      md.renderer.rules.image = (tokens, idx, options, env, self) => {
        const src = tokens[idx].attrGet('src');
        if (src) tokens[idx].attrSet('src', asset(src));
        return renderImage
          ? renderImage(tokens, idx, options, env, self)
          : self.renderToken(tokens, idx, options);
      };
    },
  },

  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/favicon.png' }],
    ['link', { rel: 'apple-touch-icon', href: '/favicon.png' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.googleapis.com' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' }],
    ['link', {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'
    }],
    ['meta', { name: 'viewport', content: 'width=device-width, initial-scale=1.0, viewport-fit=cover' }],
    ['meta', { name: 'theme-color', content: '#5D3FD3', media: '(prefers-color-scheme: light)' }],
    ['meta', { name: 'theme-color', content: '#0a0a0a', media: '(prefers-color-scheme: dark)' }],
    ['meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }],
    ['meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'default' }],
  ],

  themeConfig: {
    /**
     * The lockup, not the name set as text.
     *
     * packages/core owns the artwork and scripts/brand-assets.mjs renders it
     * to these two files; an <img> cannot inherit currentColor, so each
     * ground gets its own. siteTitle is false because the lockup already
     * says the name, and leaving it on printed it twice.
     */
    logo: { light: '/logo-light.svg', dark: '/logo-dark.svg', alt: 'iKharis' },
    siteTitle: false,

    /**
     * Empty, on purpose.
     *
     * The nav bar used to carry five dropdowns containing every page in the
     * sidebar, so the same tree was on screen twice and neither copy felt
     * authoritative. It was then cut to two links, which were still just two
     * sidebar entries promoted for no reason a reader could tell.
     *
     * The sidebar is the map and search is the shortcut. The bar now holds
     * the logo on the left and the two controls on the right, and nothing in
     * between competes with them.
     */
    nav: [],

    sidebar,

    search: {
      provider: 'local',
      options: { detailedView: true },
    },

    // No GitHub link. This is a handbook for church leaders, and pointing them
    // at a private source repository is both a dead end and the single most
    // developer-documentation thing a page can do.
    socialLinks: [],

    /**
     * The policies are not copied into this handbook.
     *
     * They used to live here as two pages, which meant the church had two
     * copies of a legal document that must only ever have one: this site
     * would have drifted from the version people actually accepted, and the
     * accepted version is the one that counts. These point at the app, which
     * serves the live text and tracks who agreed to which version.
     */
    footer: {
      message:
        'iKharis &middot; ' +
        `<a href="${APP_ORIGIN}/legal/terms">Terms &amp; Conditions</a> &middot; ` +
        `<a href="${APP_ORIGIN}/legal/privacy">Privacy Notice</a>`,
    },

    outline: { level: [2, 3], label: 'On this page' },
    docFooter: { prev: 'Previous', next: 'Next' },
  },
});
