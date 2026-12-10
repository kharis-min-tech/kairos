import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FunctionalRole } from '@kairos/types';
import { bdaOver, churchGrant, groupGrant, testAuth } from '../test-helpers';
import { composeScopeMemberIds, resolveLeaderScopeMemberIds } from './leader-scope';

/**
 * `resolveLeaderScopeMemberIds` had no test file, and it returns a three-way
 * answer in two shapes, which is the kind of contract that rots quietly:
 *
 *   null  → no narrowing. Run the query branch-wide.
 *   [...] → narrow to these member ids.
 *   []    → the scope resolved and contains nobody. Short-circuit to an empty
 *           report; do NOT read `[]` as "no filter".
 *
 * Reading `[]` as "no filter" turns "this leader leads nothing" into "this
 * leader sees the whole branch", which is the same class of mistake as the
 * scope-less capability check. So nothing below asserts the raw value: the two
 * named asserters say which of the three answers is expected, and the name is
 * the documentation.
 */
function expectBranchWide(result: string[] | null) {
  expect(result, 'branch-wide is encoded as null; [] would mean "nobody"').toBeNull();
}

function expectNarrowedTo(result: string[] | null, ids: string[]) {
  expect(result, 'expected a narrowed member-id list, got branch-wide (null)').not.toBeNull();
  expect([...(result as string[])].sort()).toEqual([...ids].sort());
}

// ── Drizzle double ─────────────────────────────────────────
//
// The function runs up to four selects in a fixed order:
//   1. fellowships this caller leads in the target branch
//   2. branch departments this caller leads in the target branch
//   3. members of (1), if any
//   4. members of (2), if any

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy']) {
    c[m] = vi.fn().mockReturnValue(c);
  }
  c['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return c;
}

let selectResults: unknown[];
const mockDb = { select: vi.fn() } as unknown as import('@kairos/database').Database;

function setupSelects(...results: unknown[]) {
  selectResults = results;
  let i = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[i] ?? [];
    i++;
    return chain(r);
  });
}

const HOME = '220e8400-0000-0000-0000-0000000000c1';
const GRANTED = '220e8400-0000-0000-0000-0000000000c2';
const FELLOWSHIP = '880e8400-0000-0000-0000-0000000000c9';
const DEPARTMENT = '990e8400-0000-0000-0000-0000000000c9';

beforeEach(() => {
  vi.clearAllMocks();
  setupSelects([], []);
});

describe('resolveLeaderScopeMemberIds: who narrows, and to what', () => {
  it('does not narrow a platform admin', async () => {
    const auth = testAuth({ systemRole: 'admin', branchId: HOME });
    expectBranchWide(await resolveLeaderScopeMemberIds(mockDb, auth, HOME));
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('does not narrow a branch grant over the branch being reported on', async () => {
    const auth = testAuth({ branchId: HOME, grants: [bdaOver(HOME)] });
    expectBranchWide(await resolveLeaderScopeMemberIds(mockDb, auth, HOME));
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('narrows a church grant to the holder, because it carries no branch read', async () => {
    const auth = testAuth({
      branchId: HOME,
      grants: [churchGrant(FunctionalRole.SafeguardingHead, HOME)],
    });
    // SafeguardingHead's reach is the safeguarding tab, church-wide. It carries
    // no `branch:read` and no group capability, so on an ATTENDANCE report it
    // is in the same position as any other member: their own rows. Church-wide
    // authority over one subject is not branch authority over another.
    expectNarrowedTo(await resolveLeaderScopeMemberIds(mockDb, auth, GRANTED), [auth.memberId]);
  });

  it('narrows a plain member with no grants at all to themselves', async () => {
    // The user's ruling, 10/12/2026: no branch grant, no branch figures. This
    // line used to return `null`, handing every ordinary member a branch-wide
    // report. `[memberId]` rather than `[]` because the honest answer is "the
    // rows about you", and `[]` would short-circuit the surface to empty and
    // hide a member's own history from them.
    const auth = testAuth({ branchId: HOME });
    expectNarrowedTo(await resolveLeaderScopeMemberIds(mockDb, auth, HOME), [auth.memberId]);
  });

  it('narrows a fellowship leader to the members of the groups they lead', async () => {
    const auth = testAuth({
      branchId: HOME,
      grants: [groupGrant('fellowship', FELLOWSHIP, HOME)],
    });
    setupSelects(
      [{ id: FELLOWSHIP }],
      [],
      [{ memberId: 'M-1' }, { memberId: 'M-2' }],
    );
    expectNarrowedTo(await resolveLeaderScopeMemberIds(mockDb, auth, HOME), ['M-1', 'M-2']);
  });

  it('unions fellowship and department membership, de-duplicated', async () => {
    const auth = testAuth({
      branchId: HOME,
      grants: [
        groupGrant('fellowship', FELLOWSHIP, HOME),
        groupGrant('department', DEPARTMENT, HOME),
      ],
    });
    setupSelects(
      [{ id: FELLOWSHIP }],
      [{ id: DEPARTMENT }],
      [{ memberId: 'M-1' }, { memberId: 'M-2' }],
      [{ memberId: 'M-2' }, { memberId: 'M-3' }],
    );
    expectNarrowedTo(await resolveLeaderScopeMemberIds(mockDb, auth, HOME), [
      'M-1',
      'M-2',
      'M-3',
    ]);
  });

  it('resolves a leader who leads nothing to [] — nobody, not everybody', async () => {
    const auth = testAuth({
      branchId: HOME,
      grants: [groupGrant('fellowship', FELLOWSHIP, HOME)],
    });
    setupSelects([], []);
    const result = await resolveLeaderScopeMemberIds(mockDb, auth, HOME);
    expect(result, 'an empty scope must be [], which short-circuits').toEqual([]);
    expect(result).not.toBeNull();
  });

  it('resolves led groups that contain no members to an empty scope', async () => {
    const auth = testAuth({
      branchId: HOME,
      grants: [groupGrant('fellowship', FELLOWSHIP, HOME)],
    });
    setupSelects([{ id: FELLOWSHIP }], [], []);
    expect(await resolveLeaderScopeMemberIds(mockDb, auth, HOME)).toEqual([]);
  });

  it('narrows a dual-grant caller on the branch their grant does NOT cover', async () => {
    // The only case where scoping this check is observable, and the reason a
    // test written the obvious way proves nothing: a department lead in HOME
    // who also holds Branch Data Admin over GRANTED, asking for a report on
    // HOME. The scope-less check saw `branch:read` (over GRANTED) and returned
    // "no narrowing", handing them all of HOME. A single-grant Branch Data
    // Admin instead falls through to the group check, holds nothing there, and
    // gets branch-wide from the NEXT line either way.
    const auth = testAuth({
      branchId: HOME,
      grants: [groupGrant('department', DEPARTMENT, HOME), bdaOver(GRANTED)],
    });
    // No led fellowships, so the fellowship-members select is skipped and the
    // department-members select is the THIRD call, not the fourth.
    setupSelects([], [{ id: DEPARTMENT }], [{ memberId: 'M-9' }]);
    expectNarrowedTo(await resolveLeaderScopeMemberIds(mockDb, auth, HOME), ['M-9']);
  });

  it('still does not narrow that same caller on the branch their grant DOES cover', async () => {
    const auth = testAuth({
      branchId: HOME,
      grants: [groupGrant('department', DEPARTMENT, HOME), bdaOver(GRANTED)],
    });
    expectBranchWide(await resolveLeaderScopeMemberIds(mockDb, auth, GRANTED));
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe('composeScopeMemberIds: the four-row truth table, asserted', () => {
  // Pure, exported, and until now untested, while its docstring has carried a
  // four-row truth table that nothing checked.
  it.each([
    ['branch-wide + no filter', null, null, null],
    ['branch-wide + explicit filter', null, ['M-1', 'M-2'], ['M-1', 'M-2']],
    ['leader scope + no filter', ['M-1', 'M-2'], null, ['M-1', 'M-2']],
    ['leader scope + explicit filter', ['M-1', 'M-2'], ['M-2', 'M-3'], ['M-2']],
  ] as [string, string[] | null, string[] | null, string[] | null][])(
    '%s',
    (_name, leaderIds, filterIds, expected) => {
      expect(composeScopeMemberIds(leaderIds, filterIds)).toEqual(expected);
    },
  );

  it('keeps an empty leader scope empty, even against a filter', () => {
    // The row that matters: `[]` must survive composition as `[]`. If it
    // collapsed to null, a leader who leads nobody would get a branch-wide
    // report, which is the whole failure this encoding exists to prevent.
    expect(composeScopeMemberIds([], ['M-1'])).toEqual([]);
    expect(composeScopeMemberIds([], null)).toEqual([]);
  });

  it('keeps an empty explicit filter empty', () => {
    expect(composeScopeMemberIds(null, [])).toEqual([]);
    expect(composeScopeMemberIds(['M-1'], [])).toEqual([]);
  });

  it('never returns null unless both inputs are null', () => {
    const inputs: (string[] | null)[] = [null, [], ['M-1']];
    for (const a of inputs) {
      for (const b of inputs) {
        const composed = composeScopeMemberIds(a, b);
        if (a === null && b === null) expect(composed).toBeNull();
        else expect(composed).not.toBeNull();
      }
    }
  });
});
