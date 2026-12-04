/**
 * The stage: a visible cursor, a caption, and a runner that performs a flow.
 *
 * A browser does not record its own pointer. Playwright's mouse moves the real
 * input and fires the real events, so hover states and focus rings behave, but
 * the recording shows menus opening with nothing touching them, which reads as
 * a glitch rather than as somebody using the product. So a cursor is drawn.
 *
 * It is drawn *and* moved: `page.mouse.move` and the painted cursor travel
 * together on every step. Painting alone loses every hover state in the
 * product; moving alone loses the pointer. Both, or the footage is wrong in
 * one of two ways.
 *
 * Captions carry the whole explanation, because these clips are silent. They
 * are one short imperative per step, on screen for as long as that step takes,
 * and they are the same words the page around them uses.
 *
 * Nothing here hides or restyles the product. The overlay is a sibling of
 * <body>'s children at a z-index nothing else uses, and it is `pointer-events:
 * none`, so it cannot intercept a click meant for the app.
 */

/** Pixels per second the cursor travels. Slower than a real hand on purpose:
 *  a viewer has to be able to follow where it went. */
const CURSOR_SPEED = 1400;
const MIN_MOVE_MS = 260;
const MAX_MOVE_MS = 900;

/** After a click, how long to let the app respond before the next step. */
const REACT_MS = 650;

/**
 * Installed with addInitScript, so it survives navigation.
 *
 * Serialised and run in the page, which is why it is one self-contained
 * function with no imports and no closure over anything here.
 */
export const STAGE_INIT = () => {
  // next-themes reads this, and the harness films both themes by setting it
  // from the outside. mfa_nag_dismissed is sessionStorage and per-context, so
  // it has to be set again on every new context.
  try {
    localStorage.setItem('theme', window.__stageTheme ?? 'dark');
  } catch { /* storage blocked */ }
  try {
    sessionStorage.setItem('kairos.mfa_nag_dismissed', '1');
  } catch { /* ditto */ }

  /**
   * Blurs named people out of the frame.
   *
   * For filming against a deployment rather than the seeded local stack, where
   * the records belong to actual members. `window.__stageRedact` is a list of
   * names set from the harness; anything matching is wrapped and blurred in
   * the DOM, before a frame is ever captured.
   *
   * Done in the page, not to the pixels afterwards. Blurring a video means
   * finding the text again in every frame, and it moves: a list scrolls, a
   * dropdown opens over it. Here the name is blurred wherever it is drawn, for
   * as long as it is drawn, including in anything rendered later.
   *
   * It covers the names it is given and nothing else. A member who is not on
   * the list is filmed in full, so that list is the whole of the protection.
   */
  const redact = () => {
    const names = window.__stageRedact ?? [];
    if (!document.body) return;
    /**
     * Each name, plus the shapes it takes in an address.
     *
     * Blurring only the display name leaves "ruth.adeleke@kharis.org" sitting
     * underneath it in full, which gives up the same name and an address with
     * it. So every name also matches its dotted, underscored, hyphenated and
     * run-together forms.
     *
     * Initials are deliberately not matched: "RA" on an avatar is two letters
     * that would blur half the page.
     */
    const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const source = names
      .flatMap((n) => {
        const parts = String(n).trim().split(/\s+/);
        const joined = parts.join('').toLowerCase();
        return [
          esc(n),
          esc(parts.join('.')),
          esc(parts.join('_')),
          esc(parts.join('-')),
          esc(joined),
        ];
      })
      .join('|');

    /**
     * And every address, whoever it belongs to.
     *
     * Naming people one at a time only covers the ones somebody already
     * knew about. The membership pool turned out to hold real people
     * against their personal gmail addresses, found by reading a frame
     * after the fact, and the next shoot would pick up whoever had joined
     * since. A pattern needs no list and cannot go out of date.
     *
     * Seed addresses are left alone: @kairos.local and @kharis.org are the
     * invented cast, and blurring those would fog half of every clip for
     * nothing.
     */
    const PERSONAL_EMAIL = String.raw`[\w.+-]+@(?!kairos\.local|kharis\.org)[\w-]+\.[\w.]+`;
    const sources = [source, PERSONAL_EMAIL].filter(Boolean);
    if (!sources.length) return;
    /**
     * Matched on elements, not on text nodes.
     *
     * React renders `{firstName} {lastName}` as three separate text nodes, so
     * no single node ever contains "Ruth Adeleke" and a text-node walker finds
     * nothing at all. The element's textContent has the whole name in it.
     *
     * The tightest element wins: if a card and the heading inside it both
     * contain the name, only the heading is blurred, so a blur never spreads
     * over a whole record.
     */
    const re = new RegExp(sources.join('|'), 'i');
    const matches = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('.kairos-stage') || el.dataset.redacted === '1') continue;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'SVG') continue;
      if (!re.test(el.textContent || '')) continue;
      // Keep only the deepest match: skip anything with a descendant that also
      // carries the name.
      if ([...el.children].some((c) => re.test(c.textContent || ''))) continue;
      matches.push(el);
    }
    for (const el of matches) {
      el.dataset.redacted = '1';
      el.style.filter = 'blur(6px)';
    }
  };
  window.__stageRedactNow = redact;

  /**
   * Presentation dressing, held for the length of the clip.
   *
   * The same swaps the screenshot harness makes, with one difference that
   * matters: a still is dressed once, just before the shutter, and a clip is
   * a few hundred stills of a single-page app re-rendering under you. So this
   * runs again on every mutation.
   *
   * It cannot loop. A node is only written when the swap actually changes it,
   * so the write that follows our own write finds nothing to do and stops. If
   * React re-renders and puts the codename back, that is a mutation, and the
   * next pass takes it out again: a frame or two of `@kairos.local` at worst,
   * against a permanent one if this ran once.
   *
   * What this changes is how the seed data reads, never what the product
   * does. No element is hidden and no layout is touched.
   */
  const SWAPS = [
    [/@kairos\.local/g, '@kharis.org'],
    [/\bNew Applicant\b/g, 'Blessing Okafor'],
    [/\bUnverified User\b/g, 'Tunde Afolabi'],
  ];

  const dress = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const was = n.nodeValue;
      if (!was || !was.trim()) continue;
      let now = was;
      for (const [rx, to] of SWAPS) now = now.replace(rx, to);
      if (now !== was) n.nodeValue = now;
    }
    // A value lives in a property, not a child node, so the walker misses it.
    for (const el of document.querySelectorAll('input')) {
      if (el.value && el.value.includes('@kairos.local')) {
        el.value = el.value.replace(/@kairos\.local/g, '@kharis.org');
      }
    }
  };

  const install = () => {
    if (document.getElementById('ikharis-stage')) {
      dress();
      return;
    }

    const style = document.createElement('style');
    style.textContent = `
      #ikharis-stage {
        position: fixed; inset: 0; z-index: 2147483647;
        pointer-events: none; font-family: Inter, system-ui, sans-serif;
      }
      #ikharis-stage .cur {
        position: absolute; top: 0; left: 0; width: 26px; height: 26px;
        margin: -3px 0 0 -3px;
        transform: translate3d(-100px, -100px, 0);
        transition: transform 0s linear;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,.45));
      }
      #ikharis-stage .ring {
        position: absolute; top: 0; left: 0; width: 34px; height: 34px;
        margin: -17px 0 0 -17px; border-radius: 50%;
        border: 2px solid #f8b537; opacity: 0;
        transform: translate3d(-100px, -100px, 0) scale(.3);
      }
      #ikharis-stage .ring.go { animation: stage-ping .45s ease-out; }
      @keyframes stage-ping {
        0%   { opacity: .95; transform: var(--at) scale(.3); }
        100% { opacity: 0;   transform: var(--at) scale(1.35); }
      }
      #ikharis-stage .cap {
        position: absolute; left: 50%; bottom: 48px;
        transform: translateX(-50%) translateY(10px);
        max-width: min(760px, 78vw);
        padding: 13px 22px; border-radius: 12px;
        background: rgba(12, 10, 20, .88);
        border: 1px solid rgba(248, 181, 55, .32);
        box-shadow: 0 10px 40px rgba(0,0,0,.45);
        color: #fff; font-size: 23px; font-weight: 500; line-height: 1.35;
        letter-spacing: -.01em; text-align: center;
        opacity: 0; transition: opacity .22s ease, transform .22s ease;
        backdrop-filter: blur(10px);
      }
      #ikharis-stage .cap.on { opacity: 1; transform: translateX(-50%) translateY(0); }
      /* The step counter carries its own ground.
         As plain white text it was legible over the dark theme and all but
         invisible over the light one, which is the sort of thing that only
         shows up on watching the light take. A chip works on both, and keeps
         it visually attached to the caption above it. */
      #ikharis-stage .step {
        position: absolute; left: 50%; bottom: 16px;
        transform: translateX(-50%);
        padding: 4px 12px; border-radius: 999px;
        background: rgba(12, 10, 20, .82);
        font-size: 13px; font-weight: 600; letter-spacing: .14em;
        color: rgba(255,255,255,.76); text-transform: uppercase;
        opacity: 0; transition: opacity .22s ease;
        backdrop-filter: blur(10px);
      }
      #ikharis-stage .step.on { opacity: 1; }
    `;

    const root = document.createElement('div');
    root.id = 'ikharis-stage';
    // A real arrow, white with a dark rim, so it reads on both a white table
    // and a dark chart. The OS cursor is not available to draw.
    root.innerHTML = `
      <div class="ring"></div>
      <svg class="cur" viewBox="0 0 26 26" aria-hidden="true">
        <path d="M5 2.2 L5 20.4 L9.7 16.1 L12.9 23.4 L16.2 22 L13 14.8 L19.3 14.3 Z"
              fill="#fff" stroke="#14121c" stroke-width="1.4" stroke-linejoin="round"/>
      </svg>
      <div class="cap"></div>
      <div class="step"></div>
    `;
    document.documentElement.appendChild(style);
    document.documentElement.appendChild(root);
    dress();

    const cur = root.querySelector('.cur');
    const ring = root.querySelector('.ring');
    const cap = root.querySelector('.cap');
    const step = root.querySelector('.step');
    let at = { x: -100, y: -100 };

    window.__stage = {
      /** Eased glide to a point. Resolves when the cursor has arrived. */
      moveTo(x, y, ms) {
        at = { x, y };
        return new Promise((resolve) => {
          cur.style.transition = `transform ${ms}ms cubic-bezier(.33,.02,.2,1)`;
          cur.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          setTimeout(resolve, ms + 20);
        });
      },
      /** The click ripple. The real click is issued by the harness. */
      ping() {
        const t = `translate3d(${at.x}px, ${at.y}px, 0)`;
        ring.style.setProperty('--at', t);
        ring.style.transform = t;
        ring.classList.remove('go');
        void ring.offsetWidth; // restart the animation
        ring.classList.add('go');
      },
      caption(text, label) {
        if (text) {
          cap.textContent = text;
          cap.classList.add('on');
        } else {
          cap.classList.remove('on');
        }
        if (label) {
          step.textContent = label;
          step.classList.add('on');
        } else {
          step.classList.remove('on');
        }
      },
      /** Takes the overlay off for the poster frame. */
      clear() {
        cap.classList.remove('on');
        step.classList.remove('on');
        cur.style.transition = 'opacity .2s ease';
        cur.style.opacity = '0';
      },
    };
  };

  /**
   * Both of these have to wait for a document.
   *
   * addInitScript runs before any page script, which is earlier than it
   * sounds: `document.documentElement` can still be null, and observing null
   * throws a TypeError that takes the rest of this function with it. The
   * symptom is not an error about the observer, it is a clip with no cursor
   * and a selector that times out twenty seconds later.
   */
  const start = () => {
    install();
    /**
     * The app is a single-page app: a route change replaces the body, and
     * every keystroke re-renders part of it. So this watches the subtree and
     * the text, which is a firehose, and is therefore coalesced to one pass
     * per frame. Running the walker on every individual mutation is slow
     * enough to show up as dropped frames in the recording.
     */
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        install();
        // Same pass as the overlay, so a name that arrives with a re-render is
        // blurred in the frame it appears in rather than the one after.
        redact();
      });
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  };

  if (document.readyState === 'loading' || !document.documentElement) {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
};

/**
 * The app's own dropdown panel.
 *
 * `CustomSelect` in packages/ui renders its options as plain `<button>`s in a
 * portal on <body>, with no listbox and no `role="option"`, so neither
 * `selectOption` nor `getByRole('option')` can see them. This is the one place
 * in the harness that knows a class name from the product, and it is written
 * down here rather than in each flow so that a restyle of that component is
 * one edit.
 *
 * Tried after `role=option`, not instead of it: native selects and anything
 * Radix-based do expose the role, and those should keep working if this
 * component is ever replaced.
 */
const PANEL = 'div.fixed.z-50.overflow-y-auto.rounded-xl';

/** The open dropdown's options, whichever kind of dropdown it is. */
async function optionsOf(page) {
  const byRole = page.getByRole('option');
  const panel = page.locator(`${PANEL} button:not([disabled])`);
  await Promise.race([
    byRole.first().waitFor({ state: 'visible', timeout: 10_000 }),
    panel.first().waitFor({ state: 'visible', timeout: 10_000 }),
  ]);
  return (await byRole.count()) ? byRole : panel;
}

/** Waits for the overlay to exist. A step that fires before it does would
 *  throw on `window.__stage`, and the whole clip is lost for want of 200ms. */
async function stageReady(page) {
  await page.waitForFunction(() => Boolean(window.__stage), null, { timeout: 15_000 });
}

/** Where to aim: the centre of the element, clamped into the viewport so a
 *  target that is half off screen still gets a visible cursor. */
async function targetPoint(page, locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('target has no box; it is not visible');
  const size = page.viewportSize();
  return {
    x: Math.min(Math.max(box.x + box.width / 2, 4), size.width - 4),
    y: Math.min(Math.max(box.y + box.height / 2, 4), size.height - 4),
  };
}

async function glide(page, point) {
  const from = await page.evaluate(() => window.__stageAt ?? { x: 0, y: 0 });
  const dist = Math.hypot(point.x - from.x, point.y - from.y);
  const ms = Math.min(MAX_MOVE_MS, Math.max(MIN_MOVE_MS, (dist / CURSOR_SPEED) * 1000));

  // Both pointers, together. The painted one is what the viewer sees; the real
  // one is what makes the product's own hover and focus states fire.
  await Promise.all([
    page.evaluate(
      ([x, y, d]) => {
        window.__stageAt = { x, y };
        return window.__stage.moveTo(x, y, d);
      },
      [point.x, point.y, ms],
    ),
    page.mouse.move(point.x, point.y, { steps: Math.max(8, Math.round(ms / 16)) }),
  ]);
  return ms;
}

const caption = (page, text, label) =>
  page.evaluate(([t, l]) => window.__stage.caption(t, l), [text ?? '', label ?? '']);

/**
 * Resolves a step's target.
 *
 * Steps name things the way the handbook does: the visible label on a button.
 * `role=` and `text=` are Playwright's own selector engines and are preferred
 * over CSS for exactly that reason, because a class name is not what the
 * reader is being told to click.
 */
function locate(page, selector) {
  if (selector.startsWith('label=')) {
    return page.getByLabel(selector.slice(6), { exact: false }).first();
  }
  if (selector.startsWith('placeholder=')) {
    return page.getByPlaceholder(selector.slice(12), { exact: false }).first();
  }
  if (selector.startsWith('button=')) {
    return page.getByRole('button', { name: selector.slice(7) }).first();
  }
  return page.locator(selector).first();
}

/**
 * Performs one step and returns how long it took.
 *
 * A step is data, not code: `{ caption, click }`, `{ caption, type }`,
 * `{ caption, goto }`. The flow files are meant to be readable and editable by
 * somebody who is not going to read this runner, and a caption that no longer
 * matches what the step does is the most likely way these clips go stale.
 */
export async function runStep(page, step, index, total) {
  const started = Date.now();
  const label = step.label ?? `Step ${index + 1} of ${total}`;

  if (step.goto) {
    /**
     * Resolve a bare path against wherever the run is pointed.
     *
     * The harness navigates for step one itself and strips that step's goto,
     * so this only ever sees a later one, and page.goto rejects "/somewhere"
     * outright: a flow that moved between two pages died on "Cannot navigate
     * to invalid URL" after the earlier steps had already done their writes.
     */
    const target = /^https?:\/\//.test(step.goto)
      ? step.goto
      : `${new URL(page.url()).origin}${step.goto}`;
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await stageReady(page);
  }

  await caption(page, step.caption, step.caption ? label : '');

  // Let a caption be read before anything moves under it. Roughly reading
  // speed for a short imperative line, floored so a two-word caption still
  // registers.
  if (step.caption) {
    await page.waitForTimeout(Math.max(900, step.caption.length * 42));
  }

  if (step.click) {
    const target = locate(page, step.click);
    await target.waitFor({ state: 'visible', timeout: 20_000 });
    await target.scrollIntoViewIfNeeded().catch(() => {});
    await glide(page, await targetPoint(page, target));
    await page.evaluate(() => window.__stage.ping());
    await target.click({ timeout: 20_000 });
    await page.waitForTimeout(step.react ?? REACT_MS);
  }

  if (step.type) {
    const [selector, text] = step.type;
    const target = locate(page, selector);
    await target.waitFor({ state: 'visible', timeout: 20_000 });
    await target.scrollIntoViewIfNeeded().catch(() => {});
    await glide(page, await targetPoint(page, target));
    await page.evaluate(() => window.__stage.ping());
    await target.click({ timeout: 20_000 });
    // 55ms a key is a brisk but human rate. Instant text appearing in a field
    // looks like a bug in the recording.
    await target.pressSequentially(String(text), { delay: 55 });
    await page.waitForTimeout(260);
  }

  if (step.select) {
    const [selector, value] = step.select;
    const target = locate(page, selector);
    await target.waitFor({ state: 'visible', timeout: 20_000 });
    await target.scrollIntoViewIfNeeded().catch(() => {});
    await glide(page, await targetPoint(page, target));
    await page.evaluate(() => window.__stage.ping());

    /**
     * Three kinds of dropdown, in order of how specific the instruction is.
     *
     * A number means "whatever is first", which is what a flow wants when the
     * particular branch or ministry is not the point of the clip and the seed
     * data may be reordered under it. Naming an option by its text is the
     * other case, and the only one worth writing out, because then the option
     * is part of the lesson.
     *
     * The app's CustomSelect is not a <select>, so selectOption throws on it.
     * That throw is expected and is the signal to open the thing and click.
     */
    // `{ random: true }` is the third case: any option will do, and which one
    // matters only in that it must not be the same one every take. The
    // ministry catalogue is the reason it exists. A branch may already have
    // the first ministry on the list, and the form does not hide the ones it
    // has, so a fixed choice means a 409 the second time the clip is shot.
    const anyOf = value && typeof value === 'object' && value.random;
    const byIndex = typeof value === 'number';
    const picked = anyOf || byIndex
      ? null
      : await target.selectOption(String(value)).then(
          () => true,
          () => false,
        );

    if (!picked) {
      await target.click();
      const options = await optionsOf(page);
      const option = anyOf
        ? options.nth(Math.floor(Math.random() * (await options.count())))
        : byIndex
          ? options.nth(value)
          : options.filter({ hasText: String(value) }).first();
      await option.waitFor({ state: 'visible', timeout: 10_000 });
      await glide(page, await targetPoint(page, option));
      await page.evaluate(() => window.__stage.ping());
      await option.click();
    }
    await page.waitForTimeout(step.react ?? REACT_MS);
  }

  /**
   * A date, in the app's own DateSelect.
   *
   * `select` cannot drive it. DateSelect is not a <select> and not a
   * CustomSelect either: its trigger carries the field's id, but the thing it
   * opens is a calendar grid of plain buttons with no id, no label and no
   * role to aim at. That is why `setting-up-a-programme` sat stubbed.
   *
   *   date: '#programDate'        a day that is open for booking
   *   date: ['#programDate', 20]  the 20th of whatever month is shown
   *
   * Why the middle of the grid when no day is named: the grid renders the
   * tail of the previous month and the head of the next one, so the same
   * number appears twice and the ends are the ambiguous part. Disabled cells
   * are filtered out first, because a form with `minDate` greys out the past
   * and clicking one silently does nothing.
   */
  if (step.date) {
    const [selector, day] = Array.isArray(step.date) ? step.date : [step.date, null];
    /**
     * A four-digit second argument is a year to navigate to, not a day to
     * click. Without this the walk reaches June 1990 correctly and then hunts
     * the day grid for a cell reading "1990", which no month has.
     */
    const yearWanted = day !== null && /^\d{4}$/.test(String(day));
    const trigger = locate(page, selector);
    await trigger.waitFor({ state: 'visible', timeout: 20_000 });
    await trigger.scrollIntoViewIfNeeded().catch(() => {});
    await glide(page, await targetPoint(page, trigger));
    await page.evaluate(() => window.__stage.ping());
    await trigger.click({ timeout: 20_000 });

    /**
     * A year, for a date that is nowhere near today.
     *
     * The calendar opens on the current month, so picking a day from it gives
     * a date of birth a few weeks old, and the form then demands a guardian.
     * The header cycles day -> month -> year, and choosing a year drops back
     * through month to day, so two clicks on the header reach the year list.
     */
    if (yearWanted) {
      // Everything here is scoped to the popover. Searching the page for a
      // button reading "1990" finds whatever else happens to say it.
      const pop = page.locator('button[aria-label="Previous"]').locator('xpath=../..').last();
      const prev = pop.locator('button[aria-label="Previous"]');
      const header = pop.locator('button[aria-label="Previous"] ~ button').first();

      await header.click({ timeout: 10_000 });
      await page.waitForTimeout(250);
      await header.click({ timeout: 10_000 });
      await page.waitForTimeout(350);

      /**
       * The year grid holds twelve years at a time, starting at a multiple of
       * twelve, and Previous steps back a whole grid. Today that opens on
       * 2016-2027, so a birth year is several pages away and how many depends
       * on the year asked for and the year it is run. Page until it shows
       * rather than counting clicks.
       */
      const want = pop.locator('button', { hasText: new RegExp(`^${day}$`) }).first();
      for (let page_ = 0; page_ < 24 && !(await want.count()); page_ += 1) {
        await prev.click({ timeout: 10_000 });
        await page.waitForTimeout(200);
      }
      if (!(await want.count())) throw new Error(`year ${day} never appeared in the picker`);

      /**
       * Plain clicks, no cursor glide, for the walk through year and month.
       *
       * Gliding needs a bounding box, and at the capture viewport the popover
       * opens past the fold, so asking for one on a year cell times out. The
       * walk is scaffolding anyway: what is worth watching is the day being
       * chosen, and that still glides below.
       */
      await want.scrollIntoViewIfNeeded().catch(() => {});
      await want.click({ timeout: 10_000 });
      await page.waitForTimeout(400);

      // Choosing a year hands over to the month view; take one, which lands
      // on the day grid the code below already knows how to drive.
      const months = pop.locator('button:not([disabled])').filter({ hasText: /^[A-Z][a-z]{2}$/ });
      if (await months.count()) {
        const month = months.nth(Math.min(5, (await months.count()) - 1));
        await month.scrollIntoViewIfNeeded().catch(() => {});
        await month.click({ timeout: 10_000 });
        await page.waitForTimeout(400);
      }
    }

    const grid = page.locator('div.grid-cols-7').last();
    // Each wait names itself. A bare "waitFor timed out" from here could be
    // the grid, the first cell or the chosen day, and telling those apart by
    // re-running the flow costs a whole shoot each time.
    await grid
      .waitFor({ state: 'visible', timeout: 10_000 })
      .catch(() => {
        throw new Error(`day grid never appeared for ${selector}`);
      });
    const cells = grid.locator('button:not([disabled])');
    await cells
      .first()
      .waitFor({ state: 'visible', timeout: 10_000 })
      .catch(() => {
        throw new Error(`day grid for ${selector} has no enabled cell`);
      });

    const count = await cells.count();
    if (count === 0) throw new Error(`no selectable day in ${selector}`);
    const cell =
      day === null || yearWanted
        ? cells.nth(Math.floor(count / 2))
        : cells.filter({ hasText: new RegExp(`^${day}$`) }).first();

    await cell.scrollIntoViewIfNeeded().catch(() => {});
    await cell
      .waitFor({ state: 'visible', timeout: 10_000 })
      .catch(() => {
        throw new Error(`day ${day} not visible in ${selector}`);
      });
    await glide(page, await targetPoint(page, cell));
    await page.evaluate(() => window.__stage.ping());
    await cell.click({ timeout: 10_000 });
    await page.waitForTimeout(step.react ?? REACT_MS);
  }

  if (step.scroll) {
    await page.evaluate(
      (by) =>
        new Promise((resolve) => {
          const from = window.scrollY;
          const t0 = performance.now();
          const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
          const tick = (now) => {
            const t = Math.min(1, (now - t0) / 1200);
            window.scrollTo(0, from + by * ease(t));
            t < 1 ? requestAnimationFrame(tick) : resolve();
          };
          requestAnimationFrame(tick);
        }),
      step.scroll,
    );
  }

  /**
   * `drag` moves one thing onto another, for boards that have no other way.
   *
   *   drag: ['[aria-roledescription="draggable"]', 'h3:has-text("Session 2")']
   *
   * dnd-kit listens on pointer events and ignores a press that never moves,
   * so a press-and-jump lands nothing: it needs a nudge past its activation
   * distance before it will treat the gesture as a drag at all, then real
   * intermediate moves, then a pause on the target so the drop zone registers
   * before the button comes up. glide drives the painted cursor and the real
   * one together, so holding the button through it films as a drag.
   */
  if (step.drag) {
    const [fromSel, toSel] = step.drag;
    const from = locate(page, fromSel);
    const to = locate(page, toSel);
    await from.waitFor({ state: 'visible', timeout: 20_000 });
    await to.waitFor({ state: 'visible', timeout: 20_000 });

    const start = await targetPoint(page, from);
    await glide(page, start);
    await page.evaluate(() => window.__stage.ping());
    await page.mouse.down();

    await page.mouse.move(start.x + 10, start.y + 10, { steps: 5 });
    await page.waitForTimeout(150);

    await glide(page, await targetPoint(page, to));
    await page.waitForTimeout(350);
    await page.mouse.up();
    await page.waitForTimeout(step.react ?? REACT_MS);
  }

  /**
   * `expect` waits for what the step produced, so it runs last.
   *
   * It reads as "and then this appears", and that is what it has to mean: a
   * step that clicks through to a form and then waits for a field on that
   * form cannot check for the field first. Checked first it waits twenty
   * seconds on the page it is leaving and loses the clip.
   */
  if (step.expect) {
    await locate(page, step.expect).waitFor({ state: 'visible', timeout: 20_000 });
  }

  /**
   * `absent` is the other half of the proof, and some steps need both.
   *
   * `expect` can only say a thing is on the page, which is not the same as
   * saying this attempt put it there. A create that collides leaves the record
   * from the attempt before it in place, so expecting its name passes while
   * the form sits in red underneath: the region clip was published that way
   * and had to be thrown out. Naming the error as well is what closes that.
   */
  if (step.absent) {
    const gone = locate(page, step.absent);
    await gone
      .waitFor({ state: 'hidden', timeout: 10_000 })
      .catch(async () => {
        if (await gone.count()) {
          const text = (await gone.first().textContent().catch(() => '')) || step.absent;
          throw new Error(`"${text.trim().slice(0, 80)}" is still on screen`);
        }
      });
  }

  /**
   * `url` is the other kind of proof, and sometimes the only honest one.
   *
   * A form that redirects to a list page on success cannot be verified by
   * looking for a link to that list: the sidebar carries the same link on
   * every page, so the check passes without the form ever having submitted.
   * Waiting for the address to change actually distinguishes the two.
   */
  if (step.url) {
    // A trailing slash means a prefix, for the common case of a form that
    // redirects to the record it just created: `/souls/` matches the id that
    // did not exist when the flow was written.
    const wanted = step.url;
    const matches = wanted.endsWith('/')
      ? (u) => u.pathname.startsWith(wanted) && u.pathname.length > wanted.length
      : (u) => u.pathname === wanted;
    await page.waitForURL(matches, { timeout: 20_000 });
  }

  if (step.hold) await page.waitForTimeout(step.hold * 1000);

  return (Date.now() - started) / 1000;
}

export { stageReady };
