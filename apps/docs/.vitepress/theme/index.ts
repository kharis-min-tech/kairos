import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import SidebarIcons from './SidebarIcons.vue'
import HomeFeatures from './HomeFeatures.vue'
import HeroLogo from './HeroLogo.vue'
import FeatureVideo from './FeatureVideo.vue'
import './custom.css'
// Nav bar layout: logo pinned left, search and theme toggle pinned right.
import './navbar.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'sidebar-nav-before': () => h(SidebarIcons),
      // `hero.name` is deliberately absent from index.md: the name is drawn as
      // the brand lockup instead. See HeroLogo.vue.
      'home-hero-info-before': () => h(HeroLogo),
      'home-features-after': () => h(HomeFeatures),
    })
  },

  /**
   * Registered globally so a page can write `<FeatureVideo id="…" />` with no
   * import block above the first heading. These pages are edited by whoever
   * is closest to the feature, and a frontmatter-adjacent script tag is the
   * sort of thing that gets deleted by somebody tidying up.
   */
  enhanceApp({ app }) {
    app.component('FeatureVideo', FeatureVideo)
  },
}
