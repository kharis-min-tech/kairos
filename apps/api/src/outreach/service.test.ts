import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createProgram, listPrograms, getProgram, updateProgram, registerWorker } from './service';
import type { Database } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { FunctionalRole } from '@kairos/types';
import {
  TEST_IDS,
  boundValues,
  branchGrant,
  grantedElsewhere,
  groupGrant,
  testAuth,
} from '../test-helpers';
import { ConflictError, ValidationError } from '@kairos/utils';

describe('Outreach Programs Service', () => {
  let mockDb: any;
  let adminAuth: AuthContext;
  let adminActingAsMemberAuth: AuthContext;
  let pastorAuth: AuthContext;

  beforeEach(() => {
    mockDb = {} as Database;
    adminAuth = {
      memberId: TEST_IDS.adminId,
      email: 'admin@kairos.local',
      systemRole: 'admin',
      activeRole: 'admin',
      branchId: TEST_IDS.branchId,
      homeBranchId: TEST_IDS.branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [], grants: [],
    };
    adminActingAsMemberAuth = {
      memberId: TEST_IDS.adminId,
      email: 'admin@kairos.local',
      systemRole: 'admin',
      activeRole: 'member',
      branchId: TEST_IDS.branchId,
      homeBranchId: TEST_IDS.branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [], grants: [],
    };
    pastorAuth = {
      memberId: TEST_IDS.pastorId,
      email: 'pastor@kairos.local',
      systemRole: 'member',
      activeRole: 'pastor' as any,
      branchId: TEST_IDS.branchId,
      homeBranchId: TEST_IDS.branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [], grants: [],
    };
  });

  describe('createProgram', () => {
    it('should create program with all fields', async () => {
      const input = {
        programName: 'Easter Outreach 2024',
        programDate: '2024-04-20',
        location: 'City Park',
        address: '123 Main St',
        city: 'Lagos',
        description: 'Easter evangelism event',
        coordinatorId: TEST_IDS.memberId,
        branchId: TEST_IDS.branchId,
        notes: 'Bring tracts',
      };

      const mockProgram = {
        id: 'program-id-1',
        ...input,
        totalSoulsReached: 0,
        isCompleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      let selectCallCount = 0;
      mockDb.select = vi.fn(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // First call: check for duplicate
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([]),
            }),
          };
        } else {
          // Second call: validate coordinator
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId }]),
            }),
          };
        }
      });

      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockProgram]),
        }),
      });

      const result = await createProgram(mockDb, input, adminAuth);

      expect(result).toEqual(mockProgram);
      expect(mockDb.insert).toHaveBeenCalled();
    });

    // Was 'should auto-set branch_id for Pastor users', and it passed on the
    // bug: the old code assigned `auth.branchId` to anyone holding any grant
    // anywhere, so the branch was not defaulted, it was overwritten. The
    // fallback is still here, but it now has to be a branch the caller holds
    // authority over, which is what makes it a default rather than a
    // relocation. `pastorAuth` carried `grants: []` and an invented
    // `activeRole: 'pastor'`, so it stood for nobody the system can mint.
    it('falls back to the caller own branch when they hold authority there', async () => {
      const input = {
        programName: 'Sunday Outreach',
        programDate: '2024-05-01',
        location: 'Market Square',
      };

      mockDb.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      });

      const valuesMock = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'prog-1', branchId: TEST_IDS.branchId }]),
      });
      mockDb.insert = vi.fn().mockReturnValue({ values: valuesMock });

      await createProgram(
        mockDb,
        input,
        testAuth({
          branchId: TEST_IDS.branchId,
          grants: [branchGrant(TEST_IDS.branchId, FunctionalRole.BranchAdmin)],
        }),
      );

      expect(valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: TEST_IDS.branchId }),
      );
    });
    it('should detect case-insensitive duplicate program names', async () => {
      const input = {
        programName: 'Easter Outreach',
        programDate: '2024-04-20',
        location: 'Park',
        branchId: TEST_IDS.branchId,
      };

      mockDb.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: 'existing-id' }]),
        }),
      });

      await expect(createProgram(mockDb, input, adminAuth)).rejects.toThrow(ConflictError);
    });

    it('should validate coordinator is active member from correct branch', async () => {
      const input = {
        programName: 'New Outreach',
        programDate: '2024-07-01',
        location: 'Church',
        coordinatorId: 'invalid-member-id',
        branchId: TEST_IDS.branchId,
      };

      mockDb.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      });

      await expect(createProgram(mockDb, input, adminAuth)).rejects.toThrow(ValidationError);
    });
  });

  describe('listPrograms', () => {
    it('should return paginated programs', async () => {
      const mockPrograms = [
        { id: 'prog-1', programName: 'Outreach 1', branchId: TEST_IDS.branchId },
        { id: 'prog-2', programName: 'Outreach 2', branchId: TEST_IDS.branchId },
      ];

      mockDb.select = vi.fn((fields) => {
        // The Active/Completed tally. Keyed on `value` rather than `count`
        // so it does not collide with the plain total below it.
        if (fields && 'isCompleted' in fields && 'value' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                groupBy: vi.fn().mockResolvedValue([]),
              }),
            }),
          };
        }
        if (fields && 'outreachId' in fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                groupBy: vi.fn().mockResolvedValue([]),
              }),
            }),
          };
        }
        // The caller's own registrations. Everyone now gets `isRegistered`,
        // not only non-leadership: whoever calls the evangelism goes out on
        // it too, so everyone can be registered and everyone should be told.
        if (fields && 'outreachId' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([]),
            }),
          };
        }
        if (fields && 'branchId' in fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                groupBy: vi.fn().mockResolvedValue([{ branchId: TEST_IDS.branchId, count: 10 }]),
              }),
            }),
          };
        }
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 2 }]),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockReturnValue({
                      orderBy: vi.fn().mockResolvedValue(mockPrograms),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      });

      const result = await listPrograms(mockDb, pastorAuth, { page: 1, limit: 20 });

      expect(result.data).toHaveLength(2);
      expect(result.meta.total).toBe(2);
    });

    it('should filter by branch for Pastor users', async () => {
      mockDb.select = vi.fn((fields) => {
        // The Active/Completed tally. Keyed on `value` rather than `count`
        // so it does not collide with the plain total below it.
        if (fields && 'isCompleted' in fields && 'value' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                groupBy: vi.fn().mockResolvedValue([]),
              }),
            }),
          };
        }
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockReturnValue({
                      orderBy: vi.fn().mockResolvedValue([]),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      });

      await listPrograms(mockDb, pastorAuth, { page: 1, limit: 20 });

      // Verify branch filter was applied
      expect(mockDb.select).toHaveBeenCalled();
    });

    it('should allow Admin to see all branches', async () => {
      mockDb.select = vi.fn((fields) => {
        // The Active/Completed tally. Keyed on `value` rather than `count`
        // so it does not collide with the plain total below it.
        if (fields && 'isCompleted' in fields && 'value' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                groupBy: vi.fn().mockResolvedValue([]),
              }),
            }),
          };
        }
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockReturnValue({
                      orderBy: vi.fn().mockResolvedValue([]),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      });

      await listPrograms(mockDb, adminAuth, { page: 1, limit: 20 });

      expect(mockDb.select).toHaveBeenCalled();
    });

    it('should apply branch isolation when admin acts as member', async () => {
      mockDb.select = vi.fn((fields) => {
        // The Active/Completed tally. Keyed on `value` rather than `count`
        // so it does not collide with the plain total below it.
        if (fields && 'isCompleted' in fields && 'value' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                groupBy: vi.fn().mockResolvedValue([]),
              }),
            }),
          };
        }
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockReturnValue({
                      orderBy: vi.fn().mockResolvedValue([]),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      });

      await listPrograms(mockDb, adminActingAsMemberAuth, { page: 1, limit: 20 });

      expect(mockDb.select).toHaveBeenCalled();
    });
  });
});

// ────────────────────────────────────────────────────────────
// A grant reaches the branch it names, and only that branch
// ────────────────────────────────────────────────────────────
//
// None of the suite above touches the branch scoping. Three of its
// listPrograms cases assert `expect(mockDb.select).toHaveBeenCalled()` and
// nothing else, so they passed on code that pinned every caller to
// `auth.branchId` and would pass on code that bound every branch in the
// church. Every case below was proved red against the pre-fix service.
//
// HOME is where the caller stands, GRANTED is the branch their grant names,
// and NB_FOREIGN is held by nobody: without that third branch an
// `enforceBranchScope` test is green before and after, because home and
// granted both pass either way.
describe('outreach programmes: a grant reaches the branch it names', () => {
  const HOME = TEST_IDS.branchId;
  const GRANTED = TEST_IDS.branch2Id;
  const FOREIGN = '660e8400-e29b-41d4-a716-4466554409f9';
  const FELLOWSHIP = TEST_IDS.fellowshipId;
  const DEPARTMENT = '990e8400-e29b-41d4-a716-4466554409fa';

  /**
   * A db double that answers by the SHAPE of the select rather than by call
   * order. `listPrograms` issues up to five selects and which of them run
   * depends on the caller's grants, so an order-coupled double would need
   * rewriting for every persona. Keyed by shape, one harness serves them all.
   */
  function programsDb(parts: {
    programs?: unknown[];
    programTotal?: number;
    statusCounts?: unknown[];
    creators?: unknown[];
    registrations?: unknown[];
    participantCounts?: unknown[];
    branchTotals?: unknown[];
    allMembersTotal?: number;
    participantTotal?: number;
    souls?: unknown[];
    participants?: unknown[];
    groupRow?: unknown[];
    nameClash?: unknown[];
    member?: unknown[];
  }) {
    const whereArgs: unknown[] = [];
    // Only the counts a case actually supplies, in the order the service
    // asks for them, so a getProgram case does not have to set a programTotal
    // it has no use for.
    const counts = [parts.programTotal, parts.allMembersTotal, parts.participantTotal].filter(
      (v) => v !== undefined,
    );
    let countIdx = 0;

    const resultFor = (fields: Record<string, unknown> | undefined): unknown => {
      const k = fields ? Object.keys(fields) : [];
      const has = (...names: string[]) => names.every((n) => k.includes(n));
      if (has('programName')) return parts.programs ?? [];
      if (has('isCompleted', 'value')) return parts.statusCounts ?? [];
      if (has('systemRole')) return parts.creators ?? [];
      if (has('outreachId', 'count')) return parts.participantCounts ?? [];
      if (has('outreachId')) return parts.registrations ?? [];
      if (has('branchId', 'count')) return parts.branchTotals ?? [];
      if (has('memberName')) return parts.participants ?? [];
      if (has('firstName') && has('status')) return parts.souls ?? [];
      if (has('homeBranchId')) return parts.member ?? [];
      if (k.length === 1 && k[0] === 'count') {
        const next = counts[countIdx++];
        return [{ count: next ?? 0 }];
      }
      if (k.length === 1 && k[0] === 'id') return parts.nameClash ?? [];
      if (has('branchId')) return parts.groupRow ?? [];
      return [];
    };

    const double = (result: unknown): unknown => {
      const self: Record<string | symbol, unknown> = {};
      return new Proxy(self, {
        get(_t, prop) {
          if (prop === 'then') {
            return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
              Promise.resolve(result).then(res, rej);
          }
          return (...args: unknown[]) => {
            if (prop === 'where') whereArgs.push(args[0]);
            return double(result);
          };
        },
      });
    };

    const values = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'prog-new', branchId: HOME }]),
    });
    const setFn = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'prog-1' }]),
      }),
    });

    return {
      select: vi.fn((fields: Record<string, unknown>) => double(resultFor(fields))),
      insert: vi.fn().mockReturnValue({ values }),
      update: vi.fn().mockReturnValue({ set: setFn }),
      whereArgs,
      insertedValues: values,
      updatedValues: setFn,
    } as never as Database & {
      whereArgs: unknown[];
      insertedValues: ReturnType<typeof vi.fn>;
      updatedValues: ReturnType<typeof vi.fn>;
      select: ReturnType<typeof vi.fn>;
      insert: ReturnType<typeof vi.fn>;
    };
  }

  const refuses = async (run: () => Promise<unknown>, message: RegExp) => {
    await expect(run()).rejects.toThrow(message);
  };

  // ── createProgram ────────────────────────────────────────
  describe('createProgram', () => {
    it('creates in the branch the grant names, not the one the caller stands in', async () => {
      const db = programsDb({});
      const auth = testAuth({
        branchId: HOME,
        grants: [branchGrant(GRANTED, FunctionalRole.BranchAdmin)],
      });

      await createProgram(
        db,
        { programName: 'Chatham Outreach', programDate: '2026-12-20', location: 'High Street', branchId: GRANTED },
        auth,
      );

      expect(db.insertedValues).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: GRANTED }),
      );
    });

    it('refuses the branch the caller stands in, when the grant names another', async () => {
      // The whole ruling in one case: a Chatham grant confers nothing over
      // Bristol. Before the fix this did not even reach a check — `branchId`
      // was overwritten with `auth.branchId` and the insert went through.
      const db = programsDb({});
      await refuses(
        () =>
          createProgram(
            db,
            { programName: 'Bristol Outreach', programDate: '2026-12-20', location: 'Park' },
            testAuth({ branchId: HOME, grants: [branchGrant(GRANTED, FunctionalRole.BranchAdmin)] }),
          ),
        /own branch, fellowship or department/,
      );
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('refuses a member who holds nothing anywhere', async () => {
      const db = programsDb({});
      await refuses(
        () =>
          createProgram(
            db,
            { programName: 'Outreach', programDate: '2026-12-20', location: 'Park', branchId: HOME },
            testAuth({ branchId: HOME }),
          ),
        /own branch, fellowship or department/,
      );
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('lets a fellowship leader create one for their own fellowship', async () => {
      // The user's model, 11/12/2026: a fellowship going on its own outreach
      // campaign. The programme is tied to the branch the fellowship sits in.
      const db = programsDb({ groupRow: [{ branchId: HOME }] });
      const auth = testAuth({
        branchId: HOME,
        grants: [groupGrant('fellowship', FELLOWSHIP, HOME)],
      });

      await createProgram(
        db,
        {
          programName: 'Zion Fellowship Campaign',
          programDate: '2026-12-20',
          location: 'Estate',
          branchId: HOME,
          fellowshipId: FELLOWSHIP,
        },
        auth,
      );

      expect(db.insertedValues).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: HOME, fellowshipId: FELLOWSHIP }),
      );
    });

    it('refuses a fellowship leader creating an unattributed branch programme', async () => {
      const db = programsDb({});
      await refuses(
        () =>
          createProgram(
            db,
            { programName: 'Branch Outreach', programDate: '2026-12-20', location: 'Park', branchId: HOME },
            testAuth({ branchId: HOME, grants: [groupGrant('fellowship', FELLOWSHIP, HOME)] }),
          ),
        /own branch, fellowship or department/,
      );
    });

    it('refuses a fellowship that belongs to a different branch, even for branch leadership', async () => {
      // `fellowshipId` scopes souls into leader views downstream, so hanging
      // another branch's fellowship off this programme would hand that
      // branch's leaders rows from here.
      const db = programsDb({ groupRow: [{ branchId: GRANTED }] });
      await refuses(
        () =>
          createProgram(
            db,
            {
              programName: 'Outreach',
              programDate: '2026-12-20',
              location: 'Park',
              branchId: HOME,
              fellowshipId: FELLOWSHIP,
            },
            testAuth({ branchId: HOME, grants: [branchGrant(HOME, FunctionalRole.BranchAdmin)] }),
          ),
        /belongs to a different branch/,
      );
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('lets a department lead create one for their own department', async () => {
      const db = programsDb({ groupRow: [{ branchId: HOME }] });
      await createProgram(
        db,
        {
          programName: 'Ushers Campaign',
          programDate: '2026-12-20',
          location: 'Estate',
          branchId: HOME,
          branchDepartmentId: DEPARTMENT,
        },
        testAuth({ branchId: HOME, grants: [groupGrant('department', DEPARTMENT, HOME)] }),
      );
      expect(db.insertedValues).toHaveBeenCalledWith(
        expect.objectContaining({ branchDepartmentId: DEPARTMENT }),
      );
    });

    it('lets a platform admin create for a branch they do not stand in', async () => {
      const db = programsDb({});
      await createProgram(
        db,
        { programName: 'Outreach', programDate: '2026-12-20', location: 'Park', branchId: FOREIGN },
        testAuth({ systemRole: 'admin', branchId: HOME }),
      );
      expect(db.insertedValues).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: FOREIGN }),
      );
    });

    it('keeps church-wide visibility a platform-admin decision', async () => {
      const db = programsDb({});
      await createProgram(
        db,
        {
          programName: 'Outreach',
          programDate: '2026-12-20',
          location: 'Park',
          branchId: HOME,
          isOpenToAllBranches: true,
        },
        testAuth({ branchId: HOME, grants: [branchGrant(HOME, FunctionalRole.BranchAdmin)] }),
      );
      expect(db.insertedValues).toHaveBeenCalledWith(
        expect.objectContaining({ isOpenToAllBranches: false }),
      );
    });
  });

  // ── listPrograms ─────────────────────────────────────────
  describe('listPrograms', () => {
    const boundBranchIds = (db: { whereArgs: unknown[] }) =>
      boundValues(db.whereArgs[0]).filter((v) => typeof v === 'string');

    /**
     * The programmes page has two tabs, Active and Completed, each showing a
     * count. Both were `programs.filter(...)` over a page of twenty, so a
     * branch with thirty programmes read "Active (14) / Completed (6)" and
     * neither number was right. The tally answers both from one query over
     * the whole visible set.
     */
    it('tallies active and completed over everything visible, not the page', async () => {
      const db = programsDb({
        programs: [],
        programTotal: 12,
        statusCounts: [
          { isCompleted: false, value: 12 },
          { isCompleted: true, value: 34 },
        ],
      });
      const result = await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
      });
      expect(result.summary).toEqual({ active: 12, completed: 34 });
    });

    it('reports zero rather than nothing for a side with no programmes', async () => {
      const db = programsDb({
        programs: [],
        programTotal: 0,
        statusCounts: [{ isCompleted: false, value: 3 }],
      });
      const result = await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
      });
      expect(result.summary).toEqual({ active: 3, completed: 0 });
    });

    /**
     * `isCompleted` is the one filter the tally must ignore, because it
     * narrows the same dimension the tally reports: honour it and the tab you
     * are not on always reads zero, which is precisely the number a tab count
     * exists to contradict.
     */
    it('narrows the page by isCompleted without narrowing the tally', async () => {
      const db = programsDb({
        programs: [],
        programTotal: 12,
        statusCounts: [
          { isCompleted: false, value: 12 },
          { isCompleted: true, value: 34 },
        ],
      });
      await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
        isCompleted: false,
      });
      // whereArgs[0] is the rows query, [1] the total, [2] the tally.
      expect(boundValues(db.whereArgs[0])).toContain(false);
      expect(boundValues(db.whereArgs[2])).not.toContain(false);
      // And the tally still honours the branch scope it must not escape.
      expect(boundValues(db.whereArgs[2])).toContain(GRANTED);
    });

    it('binds the granted branch as well as home, and never a branch nobody granted', async () => {
      const db = programsDb({ programs: [], programTotal: 0 });
      await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
      });

      const ids = boundBranchIds(db);
      expect(ids).toContain(GRANTED);
      expect(ids).toContain(HOME);
      expect(ids).not.toContain(FOREIGN);
    });

    it('binds only home for a member who holds nothing', async () => {
      const db = programsDb({ programs: [], programTotal: 0 });
      await listPrograms(db, testAuth({ branchId: HOME }), { page: 1, limit: 20 });

      const ids = boundBranchIds(db);
      expect(ids).toContain(HOME);
      expect(ids).not.toContain(GRANTED);
    });

    it('treats a requested branch as a narrowing, never a widening', async () => {
      // Asking for a branch you cannot see must not get you its rows: the
      // visible-set condition still applies alongside the filter.
      const db = programsDb({ programs: [], programTotal: 0 });
      await listPrograms(db, testAuth({ branchId: HOME }), {
        page: 1,
        limit: 20,
        branchId: FOREIGN,
      });

      const ids = boundValues(db.whereArgs[0]).filter((v) => typeof v === 'string');
      expect(ids).toContain(HOME);
      expect(ids).toContain(FOREIGN);
    });

    it("shows the creator to branch leadership over that programme's branch", async () => {
      const db = programsDb({
        programs: [{ id: 'p1', branchId: GRANTED, programName: 'X', createdBy: TEST_IDS.pastorId }],
        programTotal: 1,
        creators: [{ id: TEST_IDS.pastorId, name: 'Grace Adeyemi', systemRole: 'member' }],
      });

      const result = await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
      });

      expect(result.data[0]!.createdByName).toBe('Grace Adeyemi');
    });

    it('hides the creator on a branch the caller holds nothing over, grant elsewhere or not', async () => {
      // The discriminating case. A scope-less `branch:read` check is true for
      // anyone holding a grant anywhere, so it would show this caller the
      // creator of a HOME programme on the strength of a GRANTED grant. Only
      // a scoped check can tell the two branches apart.
      const db = programsDb({
        programs: [{ id: 'p1', branchId: HOME, programName: 'X', createdBy: TEST_IDS.pastorId }],
        programTotal: 1,
        creators: [{ id: TEST_IDS.pastorId, name: 'Grace Adeyemi', systemRole: 'member' }],
      });

      const result = await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
      });

      expect(result.data[0]!.createdByName).toBeNull();
    });

    it('hides the creator from a member with no grant over that branch', async () => {
      const db = programsDb({
        programs: [{ id: 'p1', branchId: HOME, programName: 'X', createdBy: TEST_IDS.pastorId }],
        programTotal: 1,
        creators: [{ id: TEST_IDS.pastorId, name: 'Grace Adeyemi', systemRole: 'member' }],
      });

      const result = await listPrograms(db, testAuth({ branchId: HOME }), { page: 1, limit: 20 });

      expect(result.data[0]!.createdByName).toBeNull();
    });

    it('gives worker counts for a branch the caller leads and none for one they only browse', async () => {
      const db = programsDb({
        programs: [
          { id: 'p1', branchId: GRANTED, programName: 'Granted', isOpenToAllBranches: false },
          { id: 'p2', branchId: HOME, programName: 'Home', isOpenToAllBranches: false },
        ],
        programTotal: 2,
        participantCounts: [{ outreachId: 'p1', count: 7 }],
        branchTotals: [{ branchId: GRANTED, count: 40 }],
      });

      const result = await listPrograms(db, grantedElsewhere({ home: HOME, granted: GRANTED }), {
        page: 1,
        limit: 20,
      });

      // GRANTED is held, HOME is only where they stand.
      expect(result.data[0]!.participantCount).toBe(7);
      expect(result.data[0]!.totalMembers).toBe(40);
      expect(result.data[1]!.participantCount).toBeUndefined();
      expect(result.data[1]!.totalMembers).toBeUndefined();
    });

    it('tells every caller whether they are registered, leadership included', async () => {
      const db = programsDb({
        programs: [{ id: 'p1', branchId: HOME, programName: 'X' }],
        programTotal: 1,
        registrations: [{ outreachId: 'p1' }],
      });

      const result = await listPrograms(
        db,
        testAuth({ branchId: HOME, grants: [branchGrant(HOME, FunctionalRole.BranchAdmin)] }),
        { page: 1, limit: 20 },
      );

      expect(result.data[0]!.isRegistered).toBe(true);
    });
  });
});

describe('outreach programmes: reaching one, changing one, signing up for one', () => {
  const HOME = TEST_IDS.branchId;
  const GRANTED = TEST_IDS.branch2Id;
  const FOREIGN = '660e8400-e29b-41d4-a716-4466554409f9';

  // Reuses the shape-dispatched double from the block above by rebuilding it
  // here; keeping it local to each block is cheaper than threading a shared
  // factory through two describe scopes.
  function programDb(parts: {
    program: Record<string, unknown>;
    participants?: unknown[];
    participantTotal?: number;
  }) {
    const whereArgs: unknown[] = [];
    const resultFor = (fields: Record<string, unknown> | undefined): unknown => {
      const k = fields ? Object.keys(fields) : [];
      if (k.includes('programName')) return [parts.program];
      if (k.includes('memberName')) return parts.participants ?? [];
      if (k.includes('firstName') && k.includes('status')) return [];
      if (k.length === 1 && k[0] === 'count') return [{ count: parts.participantTotal ?? 0 }];
      return [];
    };
    const double = (result: unknown): unknown =>
      new Proxy({} as Record<string | symbol, unknown>, {
        get(_t, prop) {
          if (prop === 'then') {
            return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
              Promise.resolve(result).then(res, rej);
          }
          return (...args: unknown[]) => {
            if (prop === 'where') whereArgs.push(args[0]);
            return double(result);
          };
        },
      });

    const setFn = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'prog-1' }]),
      }),
    });
    const insertValues = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'part-1' }]),
    });

    return {
      select: vi.fn((fields: Record<string, unknown>) => double(resultFor(fields))),
      update: vi.fn().mockReturnValue({ set: setFn }),
      insert: vi.fn().mockReturnValue({ values: insertValues }),
      whereArgs,
      updatedValues: setFn,
      insertedValues: insertValues,
    } as never as Database & {
      whereArgs: unknown[];
      updatedValues: ReturnType<typeof vi.fn>;
      insertedValues: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
  }

  const program = (over: Record<string, unknown> = {}) => ({
    id: 'prog-1',
    branchId: HOME,
    programName: 'Outreach',
    coordinatorId: null,
    isOpenToAllBranches: false,
    ...over,
  });

  describe('getProgram', () => {
    it('opens a programme in the granted branch', async () => {
      // Before the fix this was a 403: the guard narrowed to `auth.branchId`,
      // so the one branch the caller held authority over was the one branch
      // they could not open a programme in.
      const db = programDb({ program: program({ branchId: GRANTED }) });
      const result = await getProgram(db, 'prog-1', grantedElsewhere({ home: HOME, granted: GRANTED }));
      expect(result.id).toBe('prog-1');
    });

    it('refuses a programme in a branch nobody granted', async () => {
      const db = programDb({ program: program({ branchId: FOREIGN }) });
      await expect(
        getProgram(db, 'prog-1', grantedElsewhere({ home: HOME, granted: GRANTED })),
      ).rejects.toThrow(/your own branch/);
    });

    it('still opens an open-to-all programme from any branch', async () => {
      const db = programDb({
        program: program({ branchId: FOREIGN, isOpenToAllBranches: true }),
      });
      const result = await getProgram(db, 'prog-1', testAuth({ branchId: HOME }));
      expect(result.id).toBe('prog-1');
    });

    it('binds the visible branches on the participant list, not just home', async () => {
      const db = programDb({ program: program({ branchId: GRANTED }) });
      await getProgram(db, 'prog-1', grantedElsewhere({ home: HOME, granted: GRANTED }));

      // whereArgs[0] is the programme lookup; the participant condition follows.
      const ids = db.whereArgs.flatMap((w) => boundValues(w)).filter((v) => typeof v === 'string');
      expect(ids).toContain(GRANTED);
      expect(ids).not.toContain(FOREIGN);
    });

    it('reports the real worker total, not the length of the filtered list', async () => {
      // On an open-to-all programme the list is narrowed to the caller's own
      // branches while the total is the whole programme's. A figure labelled
      // total must not quietly mean "total in your branch".
      const db = programDb({
        program: program({ isOpenToAllBranches: true }),
        participants: [{ memberId: 'm1', memberName: 'A', branchId: HOME }],
        participantTotal: 9,
      });
      const result = await getProgram(db, 'prog-1', testAuth({ branchId: HOME }));

      expect(result.participants).toHaveLength(1);
      expect(result.statistics.totalWorkers).toBe(9);
    });
  });

  describe('updateProgram', () => {
    it('refuses a fellowship leader from another branch', async () => {
      // `canUpdate` accepted any grant held anywhere, so a Bristol fellowship
      // leader could rename, re-date or close a Chatham programme.
      const db = programDb({ program: program({ branchId: GRANTED }) });
      await expect(
        updateProgram(
          db,
          'prog-1',
          { programName: 'Renamed' },
          testAuth({
            branchId: GRANTED,
            grants: [groupGrant('fellowship', TEST_IDS.fellowshipId, HOME)],
          }),
        ),
      ).rejects.toThrow(/own branch, fellowship or department/);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('lets the programme coordinator update their own', async () => {
      const db = programDb({
        program: program({ coordinatorId: TEST_IDS.memberId }),
      });
      await updateProgram(db, 'prog-1', { location: 'New Place' }, testAuth({ branchId: HOME }));
      expect(db.updatedValues).toHaveBeenCalledWith(
        expect.objectContaining({ location: 'New Place' }),
      );
    });

    it('drops a non-admin attempt to publish a programme church-wide', async () => {
      // The create path gated this flag on platform admin and the update path
      // did not, so whoever could edit one programme could publish it to
      // every branch.
      const db = programDb({ program: program() });
      await updateProgram(
        db,
        'prog-1',
        { isOpenToAllBranches: true },
        testAuth({ branchId: HOME, grants: [branchGrant(HOME, FunctionalRole.BranchAdmin)] }),
      );

      const payload = db.updatedValues.mock.calls[0]![0] as Record<string, unknown>;
      expect(payload).not.toHaveProperty('isOpenToAllBranches');
    });
  });

  describe('registerWorker', () => {
    const memberRow = (branchId: string) => [{ id: TEST_IDS.memberId, homeBranchId: branchId }];

    function registerDb(programRow: Record<string, unknown>, member: unknown[]) {
      const base = programDb({ program: programRow });
      const original = base.select as ReturnType<typeof vi.fn>;
      (base as { select: unknown }).select = vi.fn((fields: Record<string, unknown>) => {
        if (fields && 'homeBranchId' in fields) {
          return { from: () => ({ where: () => Promise.resolve(member) }) };
        }
        return original(fields);
      });
      return base;
    }

    it('lets a member sign up for an open-to-all programme from another branch', async () => {
      // The old check compared the member's branch with the programme's for
      // every programme, open-to-all included, so nobody outside the host
      // branch could ever join a church-wide outreach.
      const db = registerDb(
        program({ branchId: FOREIGN, isOpenToAllBranches: true }),
        memberRow(HOME),
      );
      await registerWorker(db, 'prog-1', { memberId: TEST_IDS.memberId }, testAuth({ branchId: HOME }));
      expect(db.insertedValues).toHaveBeenCalled();
    });

    it('still refuses a branch-specific programme in another branch', async () => {
      const db = registerDb(program({ branchId: GRANTED }), memberRow(HOME));
      await expect(
        registerWorker(
          db,
          'prog-1',
          { memberId: TEST_IDS.memberId },
          grantedElsewhere({ home: HOME, granted: GRANTED }),
        ),
      ).rejects.toThrow(/programs in your branch/);
    });

    it('refuses signing somebody else up without branch authority over them', async () => {
      const db = registerDb(program(), memberRow(HOME));
      await expect(
        registerWorker(
          db,
          'prog-1',
          { memberId: TEST_IDS.pastorId },
          testAuth({ branchId: HOME, memberId: TEST_IDS.memberId }),
        ),
      ).rejects.toThrow(/only register yourself/);
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('lets branch leadership sign up a worker in the branch they hold', async () => {
      // Previously impossible for anyone but a platform admin, who could sign
      // up anybody in the church.
      const db = registerDb(program({ branchId: GRANTED }), memberRow(GRANTED));
      await registerWorker(
        db,
        'prog-1',
        { memberId: TEST_IDS.pastorId },
        testAuth({
          branchId: HOME,
          memberId: TEST_IDS.memberId,
          grants: [branchGrant(GRANTED, FunctionalRole.BranchAdmin)],
        }),
      );
      expect(db.insertedValues).toHaveBeenCalled();
    });
  });
});
