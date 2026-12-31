<script setup lang="ts">
/**
 * The product name at the top of the hero, as artwork rather than text.
 *
 * VitePress draws `hero.name` as a styled <h1> span, so the name was being
 * set in Inter with a gradient over it. The identity has a real horizontal
 * lockup for exactly this job, with hand-tuned spacing between the K and the
 * h and a gold `i` dot that no text treatment reproduces. `hero.name` is now
 * absent from the frontmatter and this takes its place, which also makes
 * "Church admin, finally sorted." the first thing read, as the headline it is.
 *
 * Two files rather than one, because an <img> cannot inherit currentColor.
 * They are swapped by the same `html.dark` rule the screenshots use, so the
 * logo follows the theme toggle with no flash of the wrong one.
 *
 * Both are generated from packages/core by scripts/brand-assets.mjs. Do not
 * hand-edit them.
 */
</script>

<template>
  <div class="hero-logo">
    <img class="hero-logo-img logo-light" src="/logo-light.svg" alt="iKharis" width="187" height="64" />
    <img class="hero-logo-img logo-dark" src="/logo-dark.svg" alt="iKharis" width="187" height="64" />
  </div>
</template>

<style scoped>
.hero-logo {
  margin-bottom: 14px;
}
.hero-logo-img {
  height: 64px;
  width: auto;
}

/* The light/dark swap is NOT here. Scoped `:global(html.dark)` compiled to a
   bare `html.dark { display: none }`, which hid the whole page in dark mode.
   The two rules live in custom.css beside the screenshot swap instead. */

/* No centring rule here on purpose. VitePress only centres the hero via
   `.VPHero.has-image .container`, and this hero has no image, so it stays
   left-aligned at every width and the logo must stay left with it. */
@media (max-width: 959px) {
  .hero-logo-img {
    height: 52px;
  }
}
@media (max-width: 640px) {
  .hero-logo-img {
    height: 44px;
  }
  .hero-logo {
    margin-bottom: 10px;
  }
}
</style>
