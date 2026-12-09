/**
 * Every home-screen row must navigate to the thing it names.
 *
 * Reported from the pilot: signed in as an admin, tapping a branch in the
 * home digest opened the list of ALL branches. The row knew which branch it
 * was — `HomeGroupSummary.id` — and the handler threw it away.
 *
 * It was not one slip. Three rows discarded an identifier they had been
 * given, for two different reasons:
 *
 *   branch          `group.id` existed; no `/branches/[id]` screen existed to
 *                   send it to, so the handler fell back to the list. The one
 *                   genuine structural gap: fellowships and departments have
 *                   a detail route and branches never got one.
 *   form_submitted  `item.id` IS the submission id and
 *   soul_captured   `item.id` IS the soul id. Both have detail routes. Both
 *                   pushed a list. `refs` is empty for these two kinds, which
 *                   is probably why nobody noticed the item's own id.
 *
 * This is a different failure from the RBAC work around it. Those rows are
 * correctly VISIBLE to the people seeing them; the gates are right. What is
 * wrong is where they lead — which no capability test can see, because
 * capability tests ask who may tap a thing and never where tapping it goes.
 *
 * A source-level check, like `more-tab-nav-gates`, because the defect lives in
 * a pairing between a handler and a route tree that nothing else compares.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const APP_DIR = join(__dirname, '..', 'app');
const HOME_TSX = join(APP_DIR, '(tabs)', 'index.tsx');

function homeSource(): string {
  return readFileSync(HOME_TSX, 'utf8');
}

/** Does `app/` contain a route that can receive an id at this path? */
function detailRouteExists(base: string): boolean {
  const dir = join(APP_DIR, base);
  return (
    existsSync(join(dir, '[id].tsx')) ||
    existsSync(`${dir}/[id]/index.tsx`) ||
    existsSync(join(APP_DIR, `${base}/[id].tsx`))
  );
}

describe('home navigation — rows lead to what they name', () => {
  it('reads the home screen at all, so the test cannot pass by parsing nothing', () => {
    const src = homeSource();
    expect(src).toContain('function openGroup');
    expect(src).toContain('function openActivity');
  });

  /**
   * The reported bug. A branch row must not resolve to the branch LIST — the
   * list does not know which branch was tapped, which is the whole complaint.
   */
  it('sends a tapped branch to that branch, not to the list of branches', () => {
    const src = homeSource();
    const openGroup = src.slice(src.indexOf('function openGroup'));
    const body = openGroup.slice(0, openGroup.indexOf('\n  }'));

    expect(body).toMatch(/branches\/[^'"`]*\$\{group\.id\}|branches\/\$\{group\.id\}/);
    // The bare list is what it used to do.
    expect(body).not.toMatch(/router\.push\('\/branches'\)/);
  });

  it.each([
    ['form_submitted', 'forms/submissions'],
    ['soul_captured', 'souls'],
  ])('sends %s to a single record, not to a list', (kind, base) => {
    const src = homeSource();
    const at = src.indexOf(`case '${kind}':`);
    expect(at).toBeGreaterThan(-1);
    const arm = src.slice(at, src.indexOf('return;', at));

    expect(arm).toContain('${item.id}');
    expect(arm).not.toMatch(new RegExp(`router\\.push\\('/${base}' as never\\)`));
  });

  /**
   * A row that names a queue must carry which queue it meant.
   *
   * Reported from the pilot: an admin tapping "1 safeguarding matter" landed
   * on the WELFARE tab and had to switch by hand. Both concern kinds pushed a
   * bare `/concerns`, and the screen defaults to welfare for anyone who can
   * see it — so the only people the split exists for, those holding both
   * capabilities, were the ones it failed.
   */
  it.each([
    ['welfare_concern', 'welfare'],
    ['safeguarding_concern', 'safeguarding'],
  ])('sends %s to the %s tab', (kind, tab) => {
    const src = homeSource();
    const at = src.indexOf(`case '${kind}':`);
    expect(at).toBeGreaterThan(-1);
    const arm = src.slice(at, src.indexOf('return;', at));
    expect(arm).toContain(`/concerns?tab=${tab}`);
  });

  /**
   * An approvals row must land on the queue it names.
   *
   * Reported from the pilot: tapping "member approvals" opened the inbox with
   * no filter at all, and "department join requests" opened the list of
   * departments — which knows nothing about requests.
   *
   * Three different causes for one symptom. `member_approval` had no case of
   * its own and fell through to a `default:` arm that pushes the bare inbox.
   * The two group kinds DO carry a destination when every pending request is
   * for the same group, and fall back to the bare entity list when they span
   * several — which is most of the time, and is why this looked intermittent.
   */
  it('sends member approvals to the signups queue', () => {
    const src = homeSource();
    const at = src.indexOf("case 'member_approval':");
    expect(at).toBeGreaterThan(-1);
    const arm = src.slice(at, src.indexOf('return;', at));
    expect(arm).toContain('/approvals?kind=member_signup');
  });

  it.each([
    ['fellowship_join', 'fellowships'],
    ['department_join', 'departments'],
  ])(
    '%s falls back to its own approvals queue, not to the bare %s list',
    (kind, entity) => {
      const src = homeSource();
      const at = src.indexOf(`case '${kind}':`);
      expect(at).toBeGreaterThan(-1);
      const arm = src.slice(at, src.indexOf('return;', at));

      // Still goes to the group itself when there is exactly one.
      expect(arm).toContain('${item.refs.');
      // But never to the bare entity list, which cannot know which requests.
      expect(arm).not.toMatch(new RegExp(`:\\s*'/${entity}'`));
      expect(arm).toContain(`/approvals?kind=${kind}`);
    },
  );

  /**
   * Every parameter a push carries must be read by the screen it lands on.
   *
   * `/follow-ups?queue=due` and `/follow-ups?queue=first-timers` were sent for
   * a long time by a screen that looked entirely correct, to a screen that
   * never called `useLocalSearchParams` and always opened on 'todo'. A dead
   * parameter is worse than no parameter: the intent is written down, the call
   * sites read as working, and nothing fails.
   *
   * So this walks every parameterised push in the app and checks the
   * destination reads params at all.
   */
  it('every screen that is sent a query parameter reads one', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');

    function walk(dir: string, prefix = ''): string[] {
      const out: string[] = [];
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${e.name}` : e.name;
        if (e.isDirectory()) out.push(...walk(join(dir, e.name), rel));
        else if (/\.tsx?$/.test(e.name)) out.push(rel);
      }
      return out;
    }

    const offenders: string[] = [];
    const pushRe = /router\.(?:push|replace)\(\s*[`'"]([^`'"]*\?[^`'"]*)[`'"]/g;

    for (const file of walk(APP_DIR)) {
      const src = readFileSync(join(APP_DIR, file), 'utf8');
      let m: RegExpExecArray | null;
      while ((m = pushRe.exec(src)) !== null) {
        const [path, query] = m[1]!.split('?');
        const target = path!.replace(/^\//, '');
        // The parameter NAMES carried, e.g. "queue" from "?queue=due".
        const names = (query ?? '').split('&').map((kv) => kv.split('=')[0]).filter(Boolean);

        for (const candidate of [`${target}.tsx`, `${target}/index.tsx`]) {
          const p = join(APP_DIR, candidate);
          if (!existsSync(p)) continue;
          const dest = readFileSync(p, 'utf8');

          // Precision matters here. Two weaker checks were tried and both
          // passed while the bug was present:
          //
          //   "does the file contain useLocalSearchParams"  — true of a
          //      screen that reads one parameter and ignores another.
          //   "does the file contain the word 'queue'"      — true of
          //      follow-ups.tsx via `queryKey: ['followups','queue',…]` and
          //      `canSeeQueues`, with nothing reading the parameter at all.
          //
          // So: find the variable assigned from `useLocalSearchParams`, and
          // require the name to appear in that call's type argument or as a
          // property read off that variable. Nothing else counts.
          const call = /const\s+(\w+)\s*=\s*useLocalSearchParams\s*(<[^>]*>)?/.exec(dest);
          for (const name of names) {
            const declared = call?.[2]?.includes(name) ?? false;
            const read = call?.[1]
              ? new RegExp(`\\b${call[1]}\\.${name}\\b`).test(dest)
              : false;
            if (!declared && !read) {
              offenders.push(`${m[1]}  →  app/${candidate} never reads "${name}"`);
            }
          }
        }
      }
    }

    if (offenders.length > 0) {
      throw new Error(
        'These pushes carry a query parameter the destination ignores, so the ' +
          'caller\'s intent is silently dropped:\n  ' +
          [...new Set(offenders)].join('\n  '),
      );
    }
    expect(offenders).toEqual([]);
  });

  /**
   * The structural half of the bug, kept visible rather than fixed in place.
   *
   * `/branches/edit/[id]` is the only per-branch surface mobile has, so that
   * is where a tapped branch goes. It is named for editing and gated on
   * `branch:write` — acceptable because only a system admin reaches the
   * church-altitude digest that shows branch rows, but it is a stand-in.
   *
   * When somebody adds a real `/branches/[id]`, this test should start failing
   * and the handler should be pointed at it.
   */
  it('documents that branches still have no detail route of their own', () => {
    expect(detailRouteExists('fellowships')).toBe(true);
    expect(detailRouteExists('departments')).toBe(true);

    const branchesHaveOne = detailRouteExists('branches');
    if (branchesHaveOne) {
      throw new Error(
        'A /branches/[id] route now exists. Point openGroup and openWarning ' +
          'at it instead of /branches/edit/[id], and delete this test.',
      );
    }
    expect(branchesHaveOne).toBe(false);
  });
});
