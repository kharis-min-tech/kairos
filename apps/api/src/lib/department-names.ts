// ── Department names the code matches as exact strings ─────
//
// Two departments are permission boundaries, not just catalogue entries, and
// both are resolved by comparing `departments.department_name` to a literal.
// That is a weak joint: the name is editable from the admin API, and a rename
// or a near-duplicate silently moves authority rather than erroring.
//
// Until `departments` carries a stable `system_key` column, these constants are
// the next best thing: one place to read, one place to change, and something
// `catalogue-invariants.test.ts` can assert the migrations actually create.
// Before this file the Admin name was four separate literals across three
// modules.

/**
 * The branch Admin department. Its lead and deputy resolve as Branch Data Admin
 * with no role grant at all (`auth/service.ts`), and its active members can
 * take attendance (`attendance/service.ts`) and capture first-timers
 * (`forms/service.ts`). Opening it in a branch hands out real authority.
 */
export const ADMIN_DEPARTMENT = 'Admin';

/**
 * The branch follow-up team. Its lead, alongside the branch Main Pastor, is who
 * may assign on the branch follow-up queue (`followups/assignments-service.ts`).
 *
 * The church's own department list said "Follow Up". That string is
 * deliberately unused: a second, near-identical row would leave its lead
 * refused with "Only the Follow-Up Team lead or the branch Main Pastor can
 * assign follow-ups" and nothing in the app explaining why. Migration 0077
 * asserts no such row exists.
 */
export const FOLLOW_UP_TEAM_DEPARTMENT = 'Follow-Up Team';
