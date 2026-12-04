/**
 * The one open lightbox, and who opened it.
 *
 * A module-level ref rather than provide/inject because the two callers are
 * nowhere near each other in the tree: the overlay is mounted once by the
 * layout, and the things that open it are a <FeatureVideo> somewhere in the
 * page body and a plain <img> that markdown produced and no Vue component
 * owns. An injection key would have to be threaded through both.
 *
 * Only one can be open at a time, which is the whole model: there is no
 * stack, no history entry, and no gallery. Opening a second replaces the
 * first, so a mis-aimed click cannot bury the close button under itself.
 */
import { nextTick, shallowRef } from 'vue';

export type LightboxItem =
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'video'; src: string; poster: string; label: string };

/**
 * shallowRef, not ref: the payload is replaced wholesale and never mutated
 * field by field, so deep reactivity would only cost a proxy per open.
 */
export const lightboxItem = shallowRef<LightboxItem | null>(null);

/**
 * Where focus goes when the overlay closes.
 *
 * Held here rather than in the overlay because the overlay does not exist
 * yet at the moment it is opened, and a reader who pressed Enter on a
 * screenshot should find the caret back on that screenshot afterwards, not
 * at the top of the document.
 */
let opener: HTMLElement | null = null;

export function openLightbox(item: LightboxItem, from?: HTMLElement | null): void {
  opener = from ?? (document.activeElement as HTMLElement | null);
  lightboxItem.value = item;
}

export function closeLightbox(): void {
  if (!lightboxItem.value) return;
  lightboxItem.value = null;

  // After the overlay has actually gone. Focusing an element while a
  // still-mounted overlay holds `aria-modal` leaves the caret somewhere a
  // screen reader has been told is inert.
  const target = opener;
  opener = null;
  void nextTick(() => target?.focus?.({ preventScroll: true }));
}
