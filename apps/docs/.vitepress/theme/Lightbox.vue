<script setup lang="ts">
/**
 * Click a screenshot or a clip, see it at the size it was captured.
 *
 * The figures in these pages sit in a prose column about 690px wide, while
 * the screenshots behind them are 3200px. A reader trying to find one
 * control in a populated table was being asked to read it at a fifth of the
 * size it was shot at.
 *
 * Mounted once by the layout. It finds its own triggers rather than being
 * wired up per figure, which matters because the screenshots are not
 * components: they are markdown images inside a hand-written
 * `<div class="screenshot-window">`, sixty of them across twenty-five pages.
 * Making each one clickable by hand would be sixty edits now and a forgotten
 * one every time somebody adds a page. A delegated listener on the document
 * covers every screenshot that exists and every screenshot anybody writes
 * later, including ones rendered after a client-side navigation.
 *
 * Clips come in the other way: <FeatureVideo> has a real component to put a
 * button in, so it calls openLightbox directly.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onContentUpdated } from 'vitepress';
import { closeLightbox, lightboxItem, openLightbox } from './lightbox';

const item = lightboxItem;
const panel = ref<HTMLElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const expanded = ref<HTMLVideoElement | null>(null);

const caption = computed(() => {
  const value = item.value;
  if (!value) return '';
  return value.kind === 'image' ? value.alt : value.label;
});

/** What a screenshot must sit inside to be clickable. */
const TRIGGER = '.screenshot-window img';

/**
 * Make the screenshots say that they can be opened.
 *
 * An <img> is not focusable and announces nothing, so without this the
 * feature exists only for people using a mouse. role=button rather than
 * wrapping each one in a real <button>: the wrapper would have to go inside
 * the markdown, which is the sixty edits this component exists to avoid.
 *
 * Idempotent, because onContentUpdated fires on every navigation and the
 * same nodes can survive one.
 */
function decorate(): void {
  for (const img of document.querySelectorAll<HTMLImageElement>(TRIGGER)) {
    if (img.dataset.lightbox) continue;
    img.dataset.lightbox = 'ready';
    img.setAttribute('role', 'button');
    img.setAttribute('tabindex', '0');
    img.setAttribute('aria-label', `Expand: ${img.alt || 'screenshot'}`);
  }
}

function fromImage(img: HTMLImageElement): void {
  // currentSrc, so a srcset the renderer may add later is honoured rather
  // than silently opening the fallback.
  openLightbox({ kind: 'image', src: img.currentSrc || img.src, alt: img.alt }, img);
}

function onClick(event: MouseEvent): void {
  // Let a modified click do what the reader asked: open in a tab, download,
  // whatever their platform binds. Hijacking those is the kind of thing that
  // makes a page feel broken.
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  const target = event.target as HTMLElement | null;
  const img = target?.closest?.(TRIGGER) as HTMLImageElement | null;
  if (img) fromImage(img);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && item.value) {
    closeLightbox();
    return;
  }

  if (item.value) {
    trapFocus(event);
    return;
  }

  if (event.key !== 'Enter' && event.key !== ' ') return;
  const img = (event.target as HTMLElement | null)?.closest?.(TRIGGER) as HTMLImageElement | null;
  if (!img) return;
  // Space scrolls the page by default, which would move the figure out from
  // under the reader as the overlay opens over it.
  event.preventDefault();
  fromImage(img);
}

/**
 * Keep Tab inside the overlay while it is open.
 *
 * aria-modal tells a screen reader the rest of the page is inert; it does
 * nothing to the tab order, so without this the caret walks off into a
 * document the reader has been told is not there.
 */
function trapFocus(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || !panel.value) return;
  const stops = panel.value.querySelectorAll<HTMLElement>(
    'button, video[controls], [tabindex]:not([tabindex="-1"])',
  );
  if (!stops.length) return;

  const first = stops[0];
  const last = stops[stops.length - 1];
  const active = document.activeElement;

  if (event.shiftKey && (active === first || !panel.value.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/** Only the backdrop closes. A click on the picture is not a miss. */
function onBackdrop(event: MouseEvent): void {
  if (event.target === event.currentTarget) closeLightbox();
}

/**
 * Stop the page scrolling behind the overlay, without the sideways lurch.
 *
 * Removing the scrollbar widens the viewport by its width, which shifts the
 * whole page as the overlay opens. The padding puts that width back.
 */
let padding = '';
let overflow = '';

function lockScroll(): void {
  const bar = window.innerWidth - document.documentElement.clientWidth;
  padding = document.body.style.paddingRight;
  overflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  if (bar > 0) document.body.style.paddingRight = `${bar}px`;
}

function unlockScroll(): void {
  document.body.style.overflow = overflow;
  document.body.style.paddingRight = padding;
}

watch(item, async (value, previous) => {
  if (value && !previous) lockScroll();
  if (!value && previous) unlockScroll();
  if (!value) return;

  // Focus the close button, so Esc is not the only way out for somebody on a
  // keyboard and the first Tab lands somewhere predictable.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  closeButton.value?.focus({ preventScroll: true });

  if (value.kind === 'video' && expanded.value) {
    expanded.value.muted = true;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // A refused play is ordinary here, and the controls are already on.
      void expanded.value.play().catch(() => {});
    }
  }
});

onMounted(() => {
  decorate();
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onClick);
  document.removeEventListener('keydown', onKeydown);
  if (item.value) unlockScroll();
});

onContentUpdated(() => {
  // A navigation while the overlay is open would leave it showing a figure
  // from the page the reader has just left.
  closeLightbox();
  decorate();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="lb">
      <div
        v-if="item"
        ref="panel"
        class="lb"
        role="dialog"
        aria-modal="true"
        :aria-label="caption || 'Expanded view'"
        @click="onBackdrop"
      >
        <button ref="closeButton" type="button" class="lb-close" aria-label="Close" @click="closeLightbox">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </button>

        <figure class="lb-stage">
          <img v-if="item.kind === 'image'" class="lb-media" :src="item.src" :alt="item.alt" />
          <video
            v-else
            ref="expanded"
            class="lb-media"
            :src="item.src"
            :poster="item.poster"
            :aria-label="item.label"
            controls
            loop
            muted
            playsinline
            disablepictureinpicture
          ></video>

          <figcaption v-if="caption">{{ caption }}</figcaption>
        </figure>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.lb {
  position: fixed;
  inset: 0;
  /* Above the VitePress navbar (30) and its sidebar backdrop (60). */
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(12px, 3vw, 40px);
  background: rgba(16, 12, 32, 0.82);
  backdrop-filter: blur(4px);
  cursor: zoom-out;
}

.lb-stage {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 100%;
  max-height: 100%;
  cursor: default;
}

/*
 * Every screenshot is landscape (3200x2000 at the tallest), so fitting to
 * the viewport always makes it bigger than the prose column it came from.
 * A portrait capture would need scrolling instead; there are none, and
 * guessing at one would be designing for a file that does not exist.
 */
.lb-media {
  display: block;
  max-width: 100%;
  max-height: calc(100vh - 7rem);
  width: auto;
  height: auto;
  border-radius: 8px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
  background: #000;
}

.lb-stage figcaption {
  color: rgba(255, 255, 255, 0.78);
  font-size: 13px;
  line-height: 1.45;
  text-align: center;
  max-width: 68ch;
}

.lb-close {
  position: absolute;
  top: clamp(10px, 2vw, 22px);
  right: clamp(10px, 2vw, 22px);
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  cursor: pointer;
  transition: background 0.15s ease;
}
.lb-close:hover {
  background: rgba(255, 255, 255, 0.24);
}
.lb-close:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
.lb-close svg {
  width: 20px;
  height: 20px;
}

.lb-enter-active,
.lb-leave-active {
  transition: opacity 0.16s ease;
}
.lb-enter-active .lb-stage,
.lb-leave-active .lb-stage {
  transition: transform 0.16s ease;
}
.lb-enter-from,
.lb-leave-to {
  opacity: 0;
}
.lb-enter-from .lb-stage,
.lb-leave-to .lb-stage {
  transform: scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .lb-enter-active,
  .lb-leave-active,
  .lb-enter-active .lb-stage,
  .lb-leave-active .lb-stage {
    transition: none;
  }
  .lb-enter-from .lb-stage,
  .lb-leave-to .lb-stage {
    transform: none;
  }
}
</style>
