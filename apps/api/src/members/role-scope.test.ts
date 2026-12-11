/**
 * Church-scoped role assignment.
 *
 * `member_roles.scope_kind` has carried `'church'` since the Membership Admin
 * grant arrived, and three layers above it never learned: the `MemberRole`
 * type had no such field, `AssignRoleRequest.branchId` was required, and both
 * member-detail screens rendered `branchName` as the scope of every role. So
 * granting Gift Aid Admin meant answering a mandatory branch question whose
 * answer the grant ignored, and the revoke dialog offered to take the role
 * away "at London Central" when it would take it away everywhere.
 *
 * The db double dispatches on the table a query reads FROM rather than on call
 * order, because the order changes with the scope: a church grant skips the
 * branch-name lookup in the notification, so a positional queue would feed the
 * duplicate check the branch row and the test would pass for the wrong reason.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { branches, memberRoles, members, roles } from '@kairos/database';
import { CHURCH_SCOPE_ID, FunctionalRole } from '@kairos/types';
import { bdaOver, branchGrant, testAuth } from '../test-helpers';
import type { AuthContext } from '@kairos/types';

const recordAuditEvent = vi.fn();
const dispatchNotification = vi.fn();

vi.mock('../audit/service', () => ({
  recordAuditEvent: (...args: unknown[]) => recordAuditEvent(...args),
  AuditAction: {},
  AuditOutcome: {},
}));
vi.mock('../notifications/service', () => ({
  dispatchNotification: (...args: unknown[]) => dispatchNotification(...args),
}));

import { assignRole, getMemberRoles, listRoles, removeRole } from './service';

// ── Fixtures ──────────────────────────────────────────────

const BRANCH = '220e8400-0000-0000-0000-000000000002';
const FOREIGN_BRANCH = '220e8400-0000-0000-0000-0000000000ff';
const MEMBER = '330e8400-0000-0000-0000-000000000003';
const ROLE = '550e8400-0000-0000-0000-000000000005';
const ASSIGNMENT = '660e8400-0000-0000-0000-000000000006';

const admin = {
  memberId: 'admin-1',
  email: 'admin@test.com',
  systemRole: 'admin',
  branchId: BRANCH,
  grants: [],
} as unknown as AuthContext;

/** An admin whose session is pinned to one branch. Dormant today: nothing
 *  mints `auth.scope` since the role switcher was removed. Kept because
 *  `enforceScopeAllows` is the check that would fire if it returned, and the
 *  church path must not be caught by it. */
function pinnedTo(branchId: string): AuthContext {
  return { ...admin, scope: { kind: 'branch' as const, id: branchId } } as AuthContext;
}

// ── The db double ─────────────────────────────────────────

type Rows = Record<string, unknown>[];
type Tables = {
  members?: Rows;
  roles?: Rows;
  branches?: Rows;
  memberRoles?: Rows;
};

let insertedValues: Record<string, unknown>[];
let updatedSets: Record<string, unknown>[];

function makeDb(tables: Tables, updateResult: Rows = [{ id: ASSIGNMENT, roleId: ROLE }]) {
  insertedValues = [];
  updatedSets = [];

  function chainFor(resolve: () => unknown) {
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset', 'returning']) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    // Lazily resolved, so `from` has already been called by the time the
    // answer is chosen.
    chain['then'] = (done: (v: unknown) => void) => done(resolve());
    return chain;
  }

  const db = {
    select: vi.fn(() => {
      let table: unknown;
      const chain = chainFor(() => {
        if (table === members) return tables.members ?? [];
        if (table === roles) return tables.roles ?? [];
        if (table === branches) return tables.branches ?? [];
        if (table === memberRoles) return tables.memberRoles ?? [];
        throw new Error('db double: query read from an unexpected table');
      });
      chain['from'] = vi.fn((t: unknown) => {
        table = t;
        return chain;
      });
      return chain;
    }),
    insert: vi.fn(() => {
      const chain = chainFor(() => [{ id: ASSIGNMENT }]);
      chain['values'] = vi.fn((v: Record<string, unknown>) => {
        insertedValues.push(v);
        return chain;
      });
      return chain;
    }),
    update: vi.fn(() => {
      const chain = chainFor(() => updateResult);
      chain['set'] = vi.fn((v: Record<string, unknown>) => {
        updatedSets.push(v);
        return chain;
      });
      return chain;
    }),
  } as unknown as import('@kairos/database').Database;

  return db;
}

/** The role row written by `assignRole`. */
function written(): Record<string, unknown> {
  const row = insertedValues[0];
  if (!row) throw new Error('nothing was inserted');
  return row;
}

/** The payload the notification was dispatched with. */
function notified(): Record<string, unknown> {
  const call = dispatchNotification.mock.calls[0];
  if (!call) throw new Error('no notification was dispatched');
  return (call[1] as { payload: Record<string, unknown> }).payload;
}

beforeEach(() => {
  recordAuditEvent.mockReset().mockResolvedValue(undefined);
  dispatchNotification.mockReset().mockResolvedValue(undefined);
});

// ── listRoles ─────────────────────────────────────────────

describe('listRoles: the catalogue says which roles need a branch', () => {
  it('marks the three church-wide roles as church-scoped', async () => {
    const db = makeDb({
      roles: [
        { id: 'r1', roleName: 'Safeguarding Head', description: null },
        { id: 'r2', roleName: 'Membership Admin', description: null },
        { id: 'r3', roleName: 'Gift Aid Admin', description: null },
      ],
    });

    const result = await listRoles(db);

    expect(result.map((r) => r.scopeKind)).toEqual(['church', 'church', 'church']);
  });

  it('marks a branch role as branch-scoped', async () => {
    const db = makeDb({ roles: [{ id: 'r1', roleName: 'Branch Data Admin', description: null }] });
    const result = await listRoles(db);
    expect(result[0]!.scopeKind).toBe('branch');
  });

  it('treats an operational role with no authority as branch-scoped', async () => {
    // "Worship Lead" is not in the FunctionalRole catalogue at all. It has
    // always been filed as a branch row and a branch is the right place for
    // it: "ushers at London" is a branch fact.
    const db = makeDb({ roles: [{ id: 'r1', roleName: 'Worship Lead', description: null }] });
    const result = await listRoles(db);
    expect(result[0]!.scopeKind).toBe('branch');
  });

  it('tells a fellowship role apart, which this endpoint cannot assign', async () => {
    // Not a church/branch binary. The picker offering Fellowship Leader gets a
    // clean refusal from `assignRole`, and `scopeKind` is what would let a
    // client stop offering it at all.
    const db = makeDb({ roles: [{ id: 'r1', roleName: 'Fellowship Leader', description: null }] });
    const result = await listRoles(db);
    expect(result[0]!.scopeKind).toBe('fellowship');
  });
});

// ── assignRole, church scope ──────────────────────────────

describe('assignRole: a church role needs no branch', () => {
  const churchRole = { id: ROLE, roleName: 'Gift Aid Admin' };

  it('files the row under the member home branch when no branch is sent', async () => {
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [churchRole],
      branches: [{ id: BRANCH }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE }, admin);

    expect(written()['scopeKind']).toBe('church');
    expect(written()['scopeId']).toBe(CHURCH_SCOPE_ID);
    // The filing handle, not the reach.
    expect(written()['branchId']).toBe(BRANCH);
  });

  it('refuses a branch role with no branch, rather than guessing the home one', async () => {
    // Guessing would be the worst outcome available: "I granted Esther Branch
    // Data Admin and it landed on the wrong branch" is a silent authority bug,
    // and an error message costs the admin one click.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [{ id: ROLE, roleName: 'Branch Data Admin' }],
    });

    await expect(assignRole(db, MEMBER, { roleId: ROLE }, admin)).rejects.toThrow(
      /applies to one branch, so a branch is required/,
    );
    expect(insertedValues).toHaveLength(0);
  });

  it('refuses a church role for a member with no home branch, instead of a 500', async () => {
    // `branch_id` is NOT NULL, so this used to reach the insert and come back
    // as a database error.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: null }],
      roles: [churchRole],
    });

    await expect(assignRole(db, MEMBER, { roleId: ROLE }, admin)).rejects.toThrow(
      /no home branch/,
    );
    expect(insertedValues).toHaveLength(0);
  });

  it('still honours an explicit branch on a church role, as the filing handle', async () => {
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [churchRole],
      branches: [{ id: FOREIGN_BRANCH }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE, branchId: FOREIGN_BRANCH }, admin);

    expect(written()['branchId']).toBe(FOREIGN_BRANCH);
    // The reach is unchanged by where it was filed.
    expect(written()['scopeId']).toBe(CHURCH_SCOPE_ID);
  });

  it('lets a branch-pinned admin grant a church role, since it names no branch', async () => {
    // The pinned-session check runs on what the CALLER sent. Resolving the
    // branch first and then checking it would refuse a church-wide grant on
    // the strength of where the member happens to live.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: FOREIGN_BRANCH }],
      roles: [churchRole],
      branches: [{ id: FOREIGN_BRANCH }],
      memberRoles: [],
    });

    await expect(
      assignRole(db, MEMBER, { roleId: ROLE }, pinnedTo(BRANCH)),
    ).resolves.toBeDefined();
  });

  it('still refuses a branch-pinned admin who names another branch', async () => {
    const db = makeDb({ members: [{ id: MEMBER, homeBranchId: BRANCH }], roles: [churchRole] });

    await expect(
      assignRole(db, MEMBER, { roleId: ROLE, branchId: FOREIGN_BRANCH }, pinnedTo(BRANCH)),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('records the scope on the audit row, not just the branch', async () => {
    // Without it the trail cannot tell "granted Gift Aid Admin over the whole
    // church" from "granted it over London", and the branch column reads as
    // the second.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [churchRole],
      branches: [{ id: BRANCH }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE }, admin);

    const metadata = (recordAuditEvent.mock.calls[0]![1] as { metadata: Record<string, unknown> })
      .metadata;
    expect(metadata['scopeKind']).toBe('church');
  });
});

// ── the notification ──────────────────────────────────────

describe('the grant email says where the role applies', () => {
  it('says the whole church for a church grant, and names no branch', async () => {
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [{ id: ROLE, roleName: 'Gift Aid Admin' }],
      branches: [{ id: BRANCH, branchName: 'London Central' }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE }, admin);

    expect(notified()['scopeLabel']).toBe('the whole church');
    expect(notified()['scopeLabel']).not.toContain('London');
  });

  it('names the branch for a branch grant', async () => {
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [{ id: ROLE, roleName: 'Branch Data Admin' }],
      branches: [{ id: BRANCH, branchName: 'London Central' }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE, branchId: BRANCH }, admin);

    expect(notified()['scopeLabel']).toBe('London Central');
  });

  it('falls back to "your branch" when the branch name does not load', async () => {
    // The old fallback was the literal 'a branch', which sounded like an
    // answer and was not one.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [{ id: ROLE, roleName: 'Branch Data Admin' }],
      branches: [{ id: BRANCH }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE, branchId: BRANCH }, admin);

    expect(notified()['scopeLabel']).toBe('your branch');
  });

  it('does not name the administrator who granted it', async () => {
    // Who holds which role is administration. Naming the actor makes it
    // personal and hands the member someone to take it up with; the audit row
    // is where that answer belongs.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [{ id: ROLE, roleName: 'Gift Aid Admin' }],
      branches: [{ id: BRANCH, branchName: 'London Central' }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE }, admin);

    expect(Object.keys(notified())).not.toContain('actorName');
  });
});

// ── removeRole ────────────────────────────────────────────

describe('removeRole: a church grant is revoked church-wide', () => {
  it('says the whole church in the revoke email', async () => {
    const db = makeDb({
      memberRoles: [{ id: ASSIGNMENT, memberId: MEMBER, branchId: BRANCH, scopeKind: 'church' }],
      roles: [{ id: ROLE, roleName: 'Gift Aid Admin' }],
      branches: [{ id: BRANCH, branchName: 'London Central' }],
    });

    await removeRole(db, MEMBER, ASSIGNMENT, admin);

    expect(notified()['scopeLabel']).toBe('the whole church');
  });

  it('lets a branch-pinned admin revoke a church grant filed in another branch', async () => {
    // Refusing on the filing handle would mean the same church-wide grant is
    // revocable or not depending on which branch the row happens to sit in.
    const db = makeDb({
      memberRoles: [
        { id: ASSIGNMENT, memberId: MEMBER, branchId: FOREIGN_BRANCH, scopeKind: 'church' },
      ],
      roles: [{ id: ROLE, roleName: 'Gift Aid Admin' }],
      branches: [{ id: FOREIGN_BRANCH, branchName: 'Bristol' }],
    });

    await expect(
      removeRole(db, MEMBER, ASSIGNMENT, pinnedTo(BRANCH)),
    ).resolves.toBeDefined();
  });

  it('still refuses a branch-pinned admin revoking another branch grant', async () => {
    const db = makeDb({
      memberRoles: [
        { id: ASSIGNMENT, memberId: MEMBER, branchId: FOREIGN_BRANCH, scopeKind: 'branch' },
      ],
    });

    await expect(removeRole(db, MEMBER, ASSIGNMENT, pinnedTo(BRANCH))).rejects.toThrow(
      /outside your current branch scope/,
    );
  });

  it('records the scope on the revoke audit row', async () => {
    const db = makeDb({
      memberRoles: [{ id: ASSIGNMENT, memberId: MEMBER, branchId: BRANCH, scopeKind: 'church' }],
      roles: [{ id: ROLE, roleName: 'Gift Aid Admin' }],
      branches: [{ id: BRANCH, branchName: 'London Central' }],
    });

    await removeRole(db, MEMBER, ASSIGNMENT, admin);

    const metadata = (recordAuditEvent.mock.calls[0]![1] as { metadata: Record<string, unknown> })
      .metadata;
    expect(metadata['scopeKind']).toBe('church');
  });
});

// ── getMemberRoles ────────────────────────────────────────

describe('getMemberRoles: the rows carry their own scope', () => {
  it('selects scopeKind and scopeId, so a client can render the scope honestly', async () => {
    // Asserted on the projection rather than the returned rows, because the
    // double answers with whatever it is given and would happily "return"
    // a field the query never asked for. The projection is the contract.
    //
    // Both member-detail screens rendered `branchName` as the scope of every
    // role. For Safeguarding Head, Membership Admin and Gift Aid Admin that
    // named one branch about authority covering all of them, and the revoke
    // dialog said it too: an admin could read "revoke Gift Aid Admin at
    // London Central", agree to that, and take away a church-wide grant.
    const db = makeDb({
      memberRoles: [
        {
          id: ASSIGNMENT,
          roleId: ROLE,
          roleName: 'Gift Aid Admin',
          branchId: BRANCH,
          branchName: 'London Central',
          scopeKind: 'church',
          scopeId: CHURCH_SCOPE_ID,
        },
      ],
    });

    await getMemberRoles(db, MEMBER, admin);

    const projection = (db.select as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(projection)).toContain('scopeKind');
    expect(Object.keys(projection)).toContain('scopeId');
  });
});

// ── who may hand out a role ───────────────────────────────

/**
 * Role assignment used to be platform-admin only on every route, so a new
 * usher at London Central had to be made one by head office. Mobile offered a
 * Branch System Admin the button anyway and the server refused it, which is
 * the pattern PR 5 was about: an affordance a client shows and the server
 * declines, with no explanation on screen.
 *
 * It is now "a Branch System Admin may assign in the branch they administer",
 * which is what `branch:rbac` has always meant and what BranchAdmin is the
 * only role to carry. The three church-wide roles stay with head office,
 * because authority over the charity is not contained by any branch.
 */
describe('a branch administrator may assign in their own branch', () => {
  const branchRole = { id: ROLE, roleName: 'Branch Data Admin' };
  const churchRole = { id: ROLE, roleName: 'Gift Aid Admin' };

  /** A Branch System Admin over one branch, home branch somewhere else. */
  function branchAdminOver(branchId: string): AuthContext {
    return testAuth({
      branchId: FOREIGN_BRANCH,
      grants: [branchGrant(branchId, FunctionalRole.BranchAdmin)],
    });
  }

  it('assigns a branch role in the branch the grant names', async () => {
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [branchRole],
      branches: [{ id: BRANCH }],
      memberRoles: [],
    });

    await expect(
      assignRole(db, MEMBER, { roleId: ROLE, branchId: BRANCH }, branchAdminOver(BRANCH)),
    ).resolves.toBeDefined();
  });

  it('refuses a branch role in a branch the grant does not name', async () => {
    // The whole sweep in one case: holding `branch:rbac` over London must not
    // confer it over Bristol, and must not confer it over the admin's own
    // home branch either.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: FOREIGN_BRANCH }],
      roles: [branchRole],
      branches: [{ id: FOREIGN_BRANCH }],
      memberRoles: [],
    });

    await expect(
      assignRole(db, MEMBER, { roleId: ROLE, branchId: FOREIGN_BRANCH }, branchAdminOver(BRANCH)),
    ).rejects.toThrow(/only manage roles in a branch you administer/);
    expect(insertedValues).toHaveLength(0);
  });

  it('may make someone else a Branch System Admin in that branch', async () => {
    // Settled deliberately: a branch administrator can appoint another one in
    // their own branch, rather than that being reserved to head office.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [{ id: ROLE, roleName: 'Branch System Admin' }],
      branches: [{ id: BRANCH }],
      memberRoles: [],
    });

    await assignRole(db, MEMBER, { roleId: ROLE, branchId: BRANCH }, branchAdminOver(BRANCH));

    expect(written()['scopeId']).toBe(BRANCH);
  });

  it('cannot grant a church-wide role, and is told why', async () => {
    // Not a missing-grant message. `branch:rbac` would not match a church
    // target in any case, because the church contains every branch and not
    // the reverse, so without a named refusal this would read as an
    // accidental gap rather than the rule.
    const db = makeDb({
      members: [{ id: MEMBER, homeBranchId: BRANCH }],
      roles: [churchRole],
      branches: [{ id: BRANCH }],
      memberRoles: [],
    });

    await expect(
      assignRole(db, MEMBER, { roleId: ROLE }, branchAdminOver(BRANCH)),
    ).rejects.toThrow(/only a church administrator can grant it/);
    expect(insertedValues).toHaveLength(0);
  });

  it('refuses a Branch Data Admin, who administers data and not authority', async () => {
    // BranchDataAdmin carries branch:read, branch:write and signup:approve,
    // and deliberately not branch:rbac. An ops role that could appoint its own
    // successors would be a privilege-escalation path out of an ops role.
    const db = makeDb({ members: [{ id: MEMBER, homeBranchId: BRANCH }], roles: [branchRole] });

    await expect(
      assignRole(db, MEMBER, { roleId: ROLE, branchId: BRANCH }, testAuth({ grants: [bdaOver(BRANCH)] })),
    ).rejects.toThrow(/Only branch administrators can manage roles/);
  });

  it('refuses a caller with no grants before reading anything', async () => {
    // A 403 must not depend on the rest of the request being well-formed, so
    // the cheap half of the check runs before the role row is read. Otherwise
    // a grantless caller probing role ids would be told which ones exist.
    const db = makeDb({});

    await expect(assignRole(db, MEMBER, { roleId: ROLE, branchId: BRANCH }, testAuth())).rejects.toThrow(
      /Only branch administrators can manage roles/,
    );
    expect(db.select).not.toHaveBeenCalled();
  });

  it('revokes a branch role in the branch the grant names', async () => {
    const db = makeDb({
      memberRoles: [{ id: ASSIGNMENT, memberId: MEMBER, branchId: BRANCH, scopeKind: 'branch' }],
      roles: [branchRole],
      branches: [{ id: BRANCH, branchName: 'London Central' }],
    });

    await expect(
      removeRole(db, MEMBER, ASSIGNMENT, branchAdminOver(BRANCH)),
    ).resolves.toBeDefined();
  });

  it('cannot revoke a role filed in a branch it does not administer', async () => {
    const db = makeDb({
      memberRoles: [
        { id: ASSIGNMENT, memberId: MEMBER, branchId: FOREIGN_BRANCH, scopeKind: 'branch' },
      ],
    });

    await expect(removeRole(db, MEMBER, ASSIGNMENT, branchAdminOver(BRANCH))).rejects.toThrow(
      /only manage roles in a branch you administer/,
    );
    expect(updatedSets).toHaveLength(0);
  });

  it('cannot revoke a church-wide role', async () => {
    // The mirror of granting: what a branch administrator could not give,
    // they cannot take away. Filed in their own branch, so the only thing
    // refusing them is the scope kind.
    const db = makeDb({
      memberRoles: [{ id: ASSIGNMENT, memberId: MEMBER, branchId: BRANCH, scopeKind: 'church' }],
    });

    await expect(removeRole(db, MEMBER, ASSIGNMENT, branchAdminOver(BRANCH))).rejects.toThrow(
      /only a church administrator can grant it/,
    );
    expect(updatedSets).toHaveLength(0);
  });

  it('still lets a platform admin do all of it', async () => {
    const db = makeDb({
      memberRoles: [{ id: ASSIGNMENT, memberId: MEMBER, branchId: FOREIGN_BRANCH, scopeKind: 'church' }],
      roles: [churchRole],
      branches: [{ id: FOREIGN_BRANCH, branchName: 'Bristol' }],
    });

    await expect(removeRole(db, MEMBER, ASSIGNMENT, admin)).resolves.toBeDefined();
  });
});
