<script setup lang="ts">
/**
 * A how-to clip, inline in the page.
 *
 * Used as `<FeatureVideo id="adding-a-member" title="Adding a member" />`.
 * The id names a flow in scripts/video/flows/howto.mjs, and that one word
 * resolves to four objects in the bucket: an mp4 and a poster frame, in each
 * theme. Nothing about the hosting is spelled out in a page.
 *
 * The clips are silent, so there is no audio control and no reason to make
 * somebody press play on a twenty-five second loop. They behave like a figure
 * rather than a video: it starts when it is on screen and stops when it is
 * not. Twenty clips on one page would otherwise all stream at once on load,
 * which is slower than the page it is meant to illustrate.
 *
 * Three cases are handled deliberately rather than left to the browser:
 *
 *   reduced motion   `prefers-reduced-motion` means a looping clip is a
 *                    hostile thing to put in front of somebody. It holds on
 *                    the poster with a visible play control, and plays only
 *                    on a deliberate press.
 *   theme            one <video> whose src changes, not two elements swapped
 *                    with CSS. The screenshots do it with CSS and so download
 *                    both themes on every page; a video is two orders of
 *                    magnitude larger and cannot afford that.
 *   not yet shot     a flow with no uploaded clip keeps its space and says so,
 *                    in both dev and production. A silent gap in a handbook
 *                    page is a defect nobody reports.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useData } from 'vitepress';
import { asset, isPublished } from '../assets';
import { lightboxItem, openLightbox } from './lightbox';

const props = withDefaults(
  defineProps<{
    /** Flow id, as named in scripts/video/flows/howto.mjs. */
    id: string;
    /** Caption under the frame. Omitted means no caption. */
    title?: string;
    /** Start paused even without a reduced-motion preference. */
    manual?: boolean;
  }>(),
  { title: '', manual: false },
);

const { isDark } = useData();

const theme = computed(() => (isDark.value ? 'dark' : 'light'));
const path = (ext: string) => `/videos/${props.id}-${theme.value}.${ext}`;

const src = computed(() => asset(path('mp4')));
const poster = computed(() => asset(path('jpg')));
const published = computed(() => isPublished(path('mp4')));

const video = ref<HTMLVideoElement | null>(null);
const expandButton = ref<HTMLButtonElement | null>(null);
const frame = ref<HTMLElement | null>(null);
const playing = ref(false);
/** Whether the clip is on screen. Only the observer writes this. */
const onScreen = ref(false);
/**
 * Whether this clip is allowed to start on its own.
 *
 * Read once on mount rather than bound to the media query: a person who
 * changes the system setting mid-page is not worth a listener, and a clip
 * that starts playing because a preference flipped is exactly the surprise
 * the preference exists to prevent.
 */
const mayAutoplay = ref(false);

let observer: IntersectionObserver | null = null;

function play() {
  // A rejected play() is normal, not exceptional: a background tab, a
  // power-saving mode, or a src that has just changed will all refuse.
  video.value?.play().then(
    () => { playing.value = true; },
    () => { playing.value = false; },
  );
}

function pause() {
  video.value?.pause();
  playing.value = false;
}

function toggle() {
  if (playing.value) pause();
  else play();
}

/**
 * Hand the clip to the overlay.
 *
 * In the prose column a clip is about 690px wide, which is a third of the
 * 1600px screen it was shot on, and the labels a reader is being asked to
 * follow are correspondingly small. The overlay also turns the native
 * controls on: at that size a scrub bar earns its place, because the step
 * somebody missed is worth going back four seconds for.
 *
 * This copy pauses. Two of the same mp4 decoding at once is a wasted
 * connection and a distraction behind the overlay.
 */
function expand() {
  if (!published.value) return;
  fromHere = true;
  pause();
  openLightbox(
    { kind: 'video', src: src.value, poster: poster.value, label: props.title || `How to: ${props.id}` },
    expandButton.value,
  );
}

/** Whether the overlay is showing this clip, as opposed to another on the
 *  page. Only the one that opened it resumes when it closes. */
let fromHere = false;

watch(lightboxItem, (value) => {
  if (value || !fromHere) return;
  fromHere = false;
  if (onScreen.value && mayAutoplay.value) play();
});

/** Back to the first frame. The only control worth having on a loop: the
 *  step somebody missed was four seconds ago, not at some scrub position. */
function restart() {
  if (!video.value) return;
  video.value.currentTime = 0;
  play();
}

onMounted(() => {
  mayAutoplay.value =
    !props.manual && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /**
   * Set the property, not just the attribute.
   *
   * Vue does not reliably reflect a static `muted` in the template onto the
   * DOM property during hydration, and an unmuted video is one a browser will
   * refuse to play without a gesture. The clip has no audio track at all, so
   * the refusal would be over nothing: every clip on the page would sit on
   * its poster, with no error anywhere to explain why.
   */
  if (video.value) video.value.muted = true;

  if (!frame.value || !published.value) return;

  // 25% visible is enough to be worth starting and generous enough that a
  // clip part-way up the viewport on load does not sit frozen.
  observer = new IntersectionObserver(
    ([entry]) => {
      onScreen.value = entry.isIntersecting;
      if (!mayAutoplay.value) return;
      if (entry.isIntersecting) play();
      else pause();
    },
    { threshold: 0.25 },
  );
  observer.observe(frame.value);
});

onBeforeUnmount(() => observer?.disconnect());

/**
 * Keep playing across a theme change.
 *
 * Changing `src` reloads the element and drops it back to a paused first
 * frame, so a clip the reader was watching stops dead the moment they hit the
 * theme toggle. Restarting it is the lesser of the two wrong answers: the
 * position is lost either way, and a running clip reads as the same clip.
 *
 * Only the one on screen, though. A page can carry several clips, and
 * restarting all of them on a theme toggle would have every clip on the page
 * fetch its other theme at once, including the ones nobody has scrolled to.
 */
watch(src, () => {
  if (onScreen.value && (playing.value || mayAutoplay.value)) requestAnimationFrame(restart);
});
</script>

<template>
  <figure class="feature-video" ref="frame">
    <div class="fv-window">
      <div class="fv-bar" aria-hidden="true"></div>

      <video
        v-if="published"
        ref="video"
        class="fv-media"
        :src="src"
        :poster="poster"
        muted
        loop
        playsinline
        preload="metadata"
        disablepictureinpicture
        :aria-label="title || `How to: ${id}`"
        @click="expand"
        @play="playing = true"
        @pause="playing = false"
      ></video>

      <div v-else class="fv-missing">
        <p>This clip has not been published yet.</p>
        <code>{{ id }}</code>
      </div>

      <div v-if="published" class="fv-controls">
        <button
          type="button"
          class="fv-btn"
          :aria-label="playing ? 'Pause' : 'Play'"
          @click="toggle"
        >
          <svg v-if="playing" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14z" />
          </svg>
        </button>
        <button
          ref="expandButton"
          type="button"
          class="fv-btn"
          aria-label="Expand"
          @click="expand"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <button type="button" class="fv-btn" aria-label="Start again" @click="restart">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M3 12a9 9 0 1 0 3.3-6.96"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
            <path d="M3 4v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </div>
    </div>

    <figcaption v-if="title">{{ title }}</figcaption>
  </figure>
</template>

<style scoped>
.feature-video {
  margin: 2rem 0;
}

/* Same window chrome as the screenshots, so a clip and a still sit together
   on a page without one looking pasted in. The titlebar height, radius and
   shadow are copied from `.screenshot-window` in custom.css on purpose; they
   are not shared, because that rule reaches inside a markdown <p> wrapper
   this component does not produce. */
.fv-window {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--vp-c-border);
  box-shadow:
    0 8px 30px rgba(93, 63, 211, 0.12),
    0 2px 6px rgba(0, 0, 0, 0.08);
  background: var(--vp-c-bg-soft);
}

.fv-bar {
  height: 36px;
  background: #ebebeb;
  border-bottom: 1px solid #d5d5d5;
}
html.dark .fv-bar {
  background: #111;
  border-bottom-color: #222;
}

/* Traffic lights, drawn once as a data URI rather than three elements. */
.fv-bar::after {
  content: '';
  position: absolute;
  top: 11px;
  left: 12px;
  width: 54px;
  height: 13px;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 54 13'%3E%3Ccircle cx='6.5' cy='6.5' r='5.5' fill='%23ff5f57'/%3E%3Ccircle cx='27' cy='6.5' r='5.5' fill='%23febc2e'/%3E%3Ccircle cx='47.5' cy='6.5' r='5.5' fill='%2328c840'/%3E%3C/svg%3E")
    no-repeat;
  pointer-events: none;
  z-index: 2;
}

/* The frame is 16:9 and declared, not measured. Without it the page reflows
   when the metadata arrives, which on a page of several clips is a visible
   jump under the reader's cursor. */
.fv-media {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #000;
  /* Clicking the frame expands it, the same gesture as a screenshot. Play
     and pause stay on the buttons, where they are labelled. */
  cursor: zoom-in;
}

.fv-missing {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  aspect-ratio: 16 / 9;
  color: var(--vp-c-text-3);
  font-size: 14px;
  text-align: center;
  padding: 1rem;
}
.fv-missing p {
  margin: 0;
}

/* Controls stay out of the way until the clip is hovered or focused within.
   They are real buttons rather than the native control bar: the native bar
   offers volume and a scrub track, and this clip has no audio and nothing
   worth scrubbing. */
.fv-controls {
  position: absolute;
  bottom: 12px;
  right: 12px;
  display: flex;
  gap: 6px;
  opacity: 0;
  transition: opacity 0.18s ease;
}
.fv-window:hover .fv-controls,
.fv-controls:focus-within {
  opacity: 1;
}

.fv-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  cursor: pointer;
  backdrop-filter: blur(6px);
  transition: background 0.15s ease;
}
.fv-btn:hover {
  background: rgba(0, 0, 0, 0.75);
}
.fv-btn:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}
.fv-btn svg {
  width: 16px;
  height: 16px;
  fill: currentColor;
}

figcaption {
  margin-top: 10px;
  font-size: 14px;
  color: var(--vp-c-text-2);
  text-align: center;
}

/* With motion reduced the clip never starts on its own, so the controls are
   the only way in and must not be hidden behind a hover. */
@media (prefers-reduced-motion: reduce) {
  .fv-controls {
    opacity: 1;
  }
}
</style>
