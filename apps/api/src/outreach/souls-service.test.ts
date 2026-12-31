import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  buildSoulsScopeFilter,
  captureSoul,
  updateSoulStatus,
  listSouls,
  reassignSoul,
  getSoul,
} from './souls-service';
import type { Database } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { FunctionalRole } from '@kairos/types';
import { TEST_IDS, boundValues, grantedElsewhere } from '../test-helpers';
import { ValidationError, ForbiddenError } from '@kairos/utils';

describe('Souls Service', () => {
  let mockDb: any;
  let adminAuth: AuthContext;
  let adminActingAsMemberAuth: AuthContext;
  let pastorAuth: AuthContext;
  let memberAuth: AuthContext;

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
    memberAuth = {
      memberId: TEST_IDS.memberId,
      email: 'member@kairos.local',
      systemRole: 'member',
      activeRole: 'member',
      branchId: TEST_IDS.branchId,
      homeBranchId: TEST_IDS.branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [], grants: [],
    };
  });

  describe('captureSoul', () => {
    it('should capture soul with required fields only', async () => {
      const input = {
        firstName: 'John',
        lastName: 'Doe',
        phone: '+234-800-1234-567',
      };

      const mockSoul = {
        id: 'soul-id-1',
        ...input,
        outreachId: null,
        assignedMemberId: memberAuth.memberId,
        status: 'New',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockSoul]),
        }),
      });

      const result = (await captureSoul(mockDb, input, memberAuth))!;

      expect(result.status).toBe('New');
      expect(result.assignedMemberId).toBe(memberAuth.memberId);
      expect(mockDb.insert).toHaveBeenCalled();
    });

    it('should auto-assign to capturing worker', async () => {
      const input = {
        firstName: 'Jane',
        lastName: 'Smith',
        phone: '08012345678',
      };

      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{
            id: 'soul-2',
            assignedMemberId: memberAuth.memberId,
            status: 'New',
          }]),
        }),
      });

      const result = (await captureSoul(mockDb, input, memberAuth))!;

      expect(result.assignedMemberId).toBe(memberAuth.memberId);
    });

    it('should initialize status to New', async () => {
      const input = {
        firstName: 'Test',
        lastName: 'User',
        phone: '1234567890',
      };

      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{
            id: 'soul-3',
            status: 'New',
          }]),
        }),
      });

      const result = (await captureSoul(mockDb, input, memberAuth))!;

      expect(result.status).toBe('New');
    });

    /**
     * Attribution ids used to be written straight from the request body with
     * nothing checked, while `listSouls` shows a leader every soul carrying
     * `fellowshipId IN (fellowships they lead)`. So any member could inject
     * rows into any leader's queue anywhere in the church by passing an id,
     * and the leader could not tell those from their own team's captures.
     *
     * Capture stays open to every member. Only the attribution is checked.
     */
    describe('attribution', () => {
      /** One `select()` answering with `rows`, for the attribution lookup. */
      function selectOnce(rows: unknown[]) {
        const chain: any = {};
        for (const m of ['select', 'from', 'where', 'limit']) chain[m] = vi.fn(() => chain);
        chain.then = (resolve: (v: unknown) => unknown) => resolve(rows);
        return vi.fn(() => chain);
      }

      function insertReturning(row: unknown) {
        return vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([row]) }),
        });
      }

      it('refuses a fellowship the capturer neither leads nor belongs to', async () => {
        // 1) the fellowship row, 2) the membership check — which finds nothing.
        const chainFor = [[{ branchId: TEST_IDS.branchId }], []];
        let call = 0;
        mockDb.select = vi.fn(() => {
          const rows = chainFor[call++]!;
          const chain: any = {};
          for (const m of ['select', 'from', 'where', 'limit']) chain[m] = vi.fn(() => chain);
          chain.then = (resolve: (v: unknown) => unknown) => resolve(rows);
          return chain;
        });
        mockDb.insert = insertReturning({ id: 'soul-x' });

        await expect(
          captureSoul(
            mockDb,
            {
              firstName: 'Injected',
              lastName: 'Row',
              phone: '1234567890',
              fellowshipId: TEST_IDS.fellowshipId,
            },
            memberAuth,
          ),
        ).rejects.toThrow(ForbiddenError);
        expect(mockDb.insert).not.toHaveBeenCalled();
      });

      it('allows a fellowship the capturer belongs to', async () => {
        const chainFor = [[{ branchId: TEST_IDS.branchId }], [{ id: 'fm-1' }]];
        let call = 0;
        mockDb.select = vi.fn(() => {
          const rows = chainFor[call++]!;
          const chain: any = {};
          for (const m of ['select', 'from', 'where', 'limit']) chain[m] = vi.fn(() => chain);
          chain.then = (resolve: (v: unknown) => unknown) => resolve(rows);
          return chain;
        });
        mockDb.insert = insertReturning({
          id: 'soul-y',
          fellowshipId: TEST_IDS.fellowshipId,
        });

        const result = (await captureSoul(
          mockDb,
          {
            firstName: 'Real',
            lastName: 'Capture',
            phone: '1234567890',
            fellowshipId: TEST_IDS.fellowshipId,
          },
          memberAuth,
        ))!;

        expect(result.fellowshipId).toBe(TEST_IDS.fellowshipId);
      });

      it('refuses a programme in another branch', async () => {
        mockDb.select = selectOnce([{ branchId: 'some-other-branch' }]);
        mockDb.insert = insertReturning({ id: 'soul-z' });

        await expect(
          captureSoul(
            mockDb,
            {
              firstName: 'Cross',
              lastName: 'Branch',
              phone: '1234567890',
              outreachId: '11111111-1111-1111-1111-111111111111',
            },
            memberAuth,
          ),
        ).rejects.toThrow(ForbiddenError);
        expect(mockDb.insert).not.toHaveBeenCalled();
      });
    });

    it('should support ad-hoc soul capture (outreach_id = null)', async () => {
      const input = {
        firstName: 'Ad-hoc',
        lastName: 'Soul',
        phone: '9876543210',
        outreachId: null,
      };

      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{
            id: 'soul-4',
            outreachId: null,
          }]),
        }),
      });

      const result = (await captureSoul(mockDb, input, memberAuth))!;

      expect(result.outreachId).toBeNull();
    });

    it('should normalize email to lowercase', async () => {
      const input = {
        firstName: 'Email',
        lastName: 'Test',
        phone: '1111111111',
        email: 'TEST@EXAMPLE.COM',
      };

      let capturedEmail = '';
      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn((vals: { email: string }) => {
          capturedEmail = vals.email;
          return {
            returning: vi.fn().mockResolvedValue([{
              id: 'soul-5',
              email: vals.email,
            }]),
          };
        }),
      });

      await captureSoul(mockDb, input, memberAuth);

      expect(capturedEmail).toBe('test@example.com');
    });
  });

  describe('updateSoulStatus', () => {
    it('should update to all six valid statuses', async () => {
      const statuses = ['New', 'Following Up', 'Interested', 'Not Interested', 'Converted', 'Lost Contact'];

      for (const status of statuses) {
        mockDb.select = vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ id: 'soul-1', status: 'New' }]),
          }),
        });

        mockDb.update = vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'soul-1', status }]),
            }),
          }),
        });

        const input: { status: string; convertedToMemberId?: string } = { status };
        if (status === 'Converted') {
          input.convertedToMemberId = TEST_IDS.memberId;
        }

        const result = (await updateSoulStatus(mockDb, 'soul-1', input, adminAuth))!;

        expect(result.status).toBe(status);
      }
    });

    it('should allow bidirectional transitions', async () => {
      // Test backward transition: Interested → Following Up
      mockDb.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: 'soul-1', status: 'Interested' }]),
        }),
      });

      mockDb.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ id: 'soul-1', status: 'Following Up' }]),
          }),
        }),
      });

      const result = (await updateSoulStatus(mockDb, 'soul-1', { status: 'Following Up' }, adminAuth))!;

      expect(result.status).toBe('Following Up');
    });

    it('should require converted_to_member_id for Converted status', async () => {
      mockDb.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: 'soul-1', status: 'New' }]),
        }),
      });

      await expect(
        updateSoulStatus(mockDb, 'soul-1', { status: 'Converted' }, adminAuth)
      ).rejects.toThrow(ValidationError);
    });

    it('should normalize status value (trim whitespace)', async () => {
      mockDb.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: 'soul-1', status: 'New' }]),
        }),
      });

      mockDb.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ id: 'soul-1', status: 'Interested' }]),
          }),
        }),
      });

      const result = (await updateSoulStatus(mockDb, 'soul-1', { status: '  Interested  ' as any }, adminAuth))!;

      expect(result.status).toBe('Interested');
    });
  });

  describe('listSouls', () => {
    it('should return paginated souls', async () => {
      const mockSouls = [
        { id: 'soul-1', firstName: 'John', lastName: 'Doe' },
        { id: 'soul-2', firstName: 'Jane', lastName: 'Smith' },
      ];

      mockDb.select = vi.fn((fields) => {
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockResolvedValue([{ count: 2 }]),
                }),
              }),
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
                      orderBy: vi.fn().mockResolvedValue(mockSouls),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      });

      const result = await listSouls(mockDb, adminAuth, { page: 1, limit: 20 });

      expect(result.data).toHaveLength(2);
      expect(result.meta.total).toBe(2);
    });

    it('should filter by assignment for Member users', async () => {
      mockDb.select = vi.fn((fields) => {
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockResolvedValue([{ count: 0 }]),
                }),
              }),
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

      await listSouls(mockDb, memberAuth, { page: 1, limit: 20 });

      expect(mockDb.select).toHaveBeenCalled();
    });

    it('should filter by branch for Pastor users', async () => {
      mockDb.select = vi.fn((fields) => {
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockResolvedValue([{ count: 0 }]),
                }),
              }),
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

      await listSouls(mockDb, pastorAuth, { page: 1, limit: 20 });

      expect(mockDb.select).toHaveBeenCalled();
    });

    it('should only show assigned souls when admin acts as member', async () => {
      mockDb.select = vi.fn((fields) => {
        if (fields && 'count' in fields) {
          return {
            from: vi.fn().mockReturnValue({
              leftJoin: vi.fn().mockReturnValue({
                leftJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockResolvedValue([{ count: 0 }]),
                }),
              }),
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

      await listSouls(mockDb, adminActingAsMemberAuth, { page: 1, limit: 20 });

      expect(mockDb.select).toHaveBeenCalled();
    });
  });

  describe('reassignSoul', () => {
    it('should update assigned_member_id', async () => {
      const newMemberId = 'new-member-id';

      mockDb.select = vi.fn(() => ({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([{
              id: 'soul-1',
              assignedMemberId: memberAuth.memberId,
              branchId: TEST_IDS.branchId,
            }]),
          })),
        })),
      }));

      mockDb.select = vi.fn((fields) => {
        if (fields && fields.id && fields.homeBranchId) {
          return {
            from: vi.fn(() => ({
              where: vi.fn().mockResolvedValue([{
                id: newMemberId,
                homeBranchId: TEST_IDS.branchId,
              }]),
            })),
          };
        }
        // Actor lookup for notification dispatch
        if (fields && fields.firstName && fields.lastName && !fields.id) {
          return {
            from: vi.fn(() => ({
              where: vi.fn().mockResolvedValue([{ firstName: 'Actor', lastName: 'User' }]),
            })),
          };
        }
        return {
          from: vi.fn(() => ({
            leftJoin: vi.fn(() => ({
              where: vi.fn().mockResolvedValue([{
                id: 'soul-1',
                assignedMemberId: memberAuth.memberId,
                branchId: TEST_IDS.branchId,
                firstName: 'Soul',
                lastName: 'Name',
              }]),
            })),
          })),
        };
      });

      mockDb.update = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{
              id: 'soul-1',
              assignedMemberId: newMemberId,
            }]),
          }),
        }),
      });

      const result = (await reassignSoul(mockDb, 'soul-1', { assignedMemberId: newMemberId }, adminAuth))!;

      expect(result.assignedMemberId).toBe(newMemberId);
    });

    it('should validate new member is active', async () => {
      mockDb.select = vi.fn(() => ({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([{
              id: 'soul-1',
              branchId: TEST_IDS.branchId,
            }]),
          })),
        })),
      }));

      mockDb.select = vi.fn((fields) => {
        if (fields && fields.id && fields.homeBranchId) {
          return {
            from: vi.fn(() => ({
              where: vi.fn().mockResolvedValue([]),
            })),
          };
        }
        return {
          from: vi.fn(() => ({
            leftJoin: vi.fn(() => ({
              where: vi.fn().mockResolvedValue([{
                id: 'soul-1',
                branchId: TEST_IDS.branchId,
              }]),
            })),
          })),
        };
      });

      await expect(
        reassignSoul(mockDb, 'soul-1', { assignedMemberId: 'invalid-member' }, adminAuth)
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('getSoul', () => {
    /**
     * `getSoul` now decides access by running the list's own scope filter
     * against this one id, so the double has to answer two different selects:
     * the row itself, and the reachability probe, which selects `{ id }`
     * alone. Returning the row for both would make every caller reachable and
     * leave the access cases asserting nothing.
     *
     * `probeWhere` captures the condition the probe carries, which is where
     * the branch ids live.
     */
    const probeWhere: unknown[] = [];
    function mockSoulRow(soul: Record<string, unknown>, reachable = false) {
      probeWhere.length = 0;
      return vi.fn((fields?: Record<string, unknown>) => {
        const isProbe = !!fields && Object.keys(fields).length === 1 && 'id' in fields;
        const rows = isProbe ? (reachable ? [{ id: soul.id }] : []) : [soul];
        const chain: Record<string, unknown> = {};
        chain.from = vi.fn(() => chain);
        chain.leftJoin = vi.fn(() => chain);
        chain.where = vi.fn((arg: unknown) => {
          if (isProbe) probeWhere.push(arg);
          return Promise.resolve(rows);
        });
        return chain;
      });
    }

    it('member assigned to the soul can read it', async () => {
      mockDb.select = mockSoulRow({ id: 'soul-1', assignedMemberId: memberAuth.memberId }, true);
      const result = await getSoul(mockDb, 'soul-1', memberAuth);
      expect(result.id).toBe('soul-1');
    });

    it('member NOT assigned to the soul gets ForbiddenError', async () => {
      mockDb.select = mockSoulRow({ id: 'soul-1', assignedMemberId: 'someone-else' }, false);
      await expect(getSoul(mockDb, 'soul-1', memberAuth)).rejects.toThrow(ForbiddenError);
    });

    it('narrows a plain member to the souls assigned to them', async () => {
      mockDb.select = mockSoulRow({ id: 'soul-1', assignedMemberId: memberAuth.memberId }, true);
      await getSoul(mockDb, 'soul-1', memberAuth);
      expect(boundValues(probeWhere[0])).toContain(memberAuth.memberId);
    });

    it('opens a soul in the branch the grant names, not the one the caller stands in', async () => {
      // Before this, `getSoul` refused every soul not personally assigned to
      // the caller and then compared the soul's branch with `auth.branchId`,
      // so the one branch a grant-holder held was the one branch whose souls
      // they could not open, while the list showed them every one of them.
      const auth = grantedElsewhere({ home: TEST_IDS.branchId, granted: TEST_IDS.branch2Id });
      mockDb.select = mockSoulRow({ id: 'soul-1', assignedMemberId: 'someone-else' }, true);

      const result = await getSoul(mockDb, 'soul-1', auth);

      expect(result.id).toBe('soul-1');
      const ids = boundValues(probeWhere[0]).filter((v) => typeof v === 'string');
      expect(ids).toContain(TEST_IDS.branch2Id);
      expect(ids).not.toContain(TEST_IDS.branchId);
    });

    it('runs no reachability probe for a platform admin', async () => {
      mockDb.select = mockSoulRow({ id: 'soul-1', assignedMemberId: 'someone-else' }, false);
      const result = await getSoul(mockDb, 'soul-1', adminAuth);
      expect(result.id).toBe('soul-1');
      expect(probeWhere).toHaveLength(0);
    });

    it('pastor in the soul\'s branch can read it', async () => {
      let call = 0;
      mockDb.select = vi.fn(() => {
        call += 1;
        if (call === 1) {
          // first select: the soul row
          return {
            from: vi.fn(() => ({
              leftJoin: vi.fn(() => ({
                leftJoin: vi.fn(() => ({
                  where: vi.fn().mockResolvedValue([{ id: 'soul-1', assignedMemberId: null }]),
                })),
              })),
            })),
          };
        }
        // Second select: the reachability probe, which selects `{ id }` and
        // returns the souls the caller may see. This mock used to return
        // `{ programBranchId, assigneeBranchId }` — the shape of a
        // hand-rolled branch comparison that no longer exists — and passed
        // only because the old code checked the row for truthiness rather
        // than reading anything off it.
        return {
          from: vi.fn(() => ({
            leftJoin: vi.fn(() => ({
              leftJoin: vi.fn(() => ({
                where: vi.fn().mockResolvedValue([{ id: 'soul-1' }]),
              })),
            })),
          })),
        };
      });
      const result = await getSoul(mockDb, 'soul-1', pastorAuth);
      expect(result.id).toBe('soul-1');
    });
  });
});

// ── buildSoulsScopeFilter: which branch does it actually read? ──

describe('buildSoulsScopeFilter — the branch granted, not the branch lived in', () => {
  const HOME = '11111111-1111-1111-1111-111111111111';
  const GRANTED = '22222222-2222-2222-2222-222222222222';

  /**
   * Collect every bound value out of a drizzle SQL tree.
   *
   * Asserting on the generated SQL text would pin the shape of the query,
   * which is not what matters here and would break on any harmless rewrite.
   * The branch ids it binds are what matters, and they are the whole bug.
   */
  function boundValues(node: unknown, out: unknown[] = []): unknown[] {
    if (node === null || node === undefined) return out;
    if (Array.isArray(node)) {
      for (const n of node) boundValues(n, out);
      return out;
    }
    if (typeof node === 'object') {
      const o = node as Record<string, unknown>;
      if ('value' in o && !('queryChunks' in o)) out.push(o['value']);
      if (Array.isArray(o['queryChunks'])) boundValues(o['queryChunks'], out);
      if (Array.isArray(o['value'])) boundValues(o['value'], out);
      return out;
    }
    return out;
  }

  const bdaOverGranted = {
    role: FunctionalRole.BranchDataAdmin,
    scope: { kind: 'branch' as const, id: GRANTED },
    branchId: GRANTED,
  };

  it('binds the granted branch and never the caller home branch', async () => {
    // Measured against the running API before this fix: a Branch Data Admin
    // granted over Freetown, home branch London Central, saw London
    // Central's 3 souls and none of Freetown's. The filter passed a
    // scope-less `authHasCapability(auth, 'branch:read')` and then narrowed
    // by `auth.branchId`, so it read a branch the caller held no grant for.
    const filter = await buildSoulsScopeFilter({} as never, {
      systemRole: 'member',
      memberId: 'M-1',
      branchId: HOME,
      grants: [bdaOverGranted],
    } as never);

    const bound = boundValues(filter);
    expect(bound).toContain(GRANTED);
    expect(bound).not.toContain(HOME);
  });

  it('still returns no filter for a platform admin', async () => {
    const filter = await buildSoulsScopeFilter({} as never, {
      systemRole: 'admin',
      memberId: 'M-1',
      branchId: HOME,
      grants: [],
    } as never);
    expect(filter).toBeUndefined();
  });

  it('narrows to the caller own souls when they are granted no branch', async () => {
    const filter = await buildSoulsScopeFilter({} as never, {
      systemRole: 'member',
      memberId: 'M-1',
      branchId: HOME,
      grants: [],
    } as never);
    const bound = boundValues(filter);
    expect(bound).toContain('M-1');
    expect(bound).not.toContain(HOME);
  });
});
