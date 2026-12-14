import { describe, it, expect } from 'vitest';
import {
  createDepartmentFollowupSchema,
  updateDepartmentFollowupSchema,
} from './schemas';
import {
  createFellowshipFollowupSchema,
  updateFellowshipFollowupSchema,
} from '../fellowships/schemas';

/**
 * Four fields, three schemas, one of them an outlier.
 *
 * `durationMinutes`, `notes`, `nextFollowUpDate` and `assignedToId` are
 * nullable on the fellowship create, the fellowship update and the department
 * update, and were non-null on the department create alone. Nothing caught it
 * because no test parsed a schema and because the shared form sends `''`
 * rather than `null` today — so the divergence was a 400 waiting on the first
 * caller that cleared a field.
 *
 * Parsed as a table rather than asserted field by field: the four names are
 * the contract, and a fifth nullable field added to one schema and not the
 * others is the same bug again.
 */
const NULLABLE_FIELDS = {
  durationMinutes: null,
  notes: null,
  nextFollowUpDate: null,
  assignedToId: null,
} as const;

const BASE = {
  contactMethod: 'Phone Call',
  contactStatus: 'Successful',
} as const;

describe('followup request schemas', () => {
  it.each([
    ['department create', createDepartmentFollowupSchema],
    ['fellowship create', createFellowshipFollowupSchema],
  ])('%s accepts an explicit null on every clearable field', (_name, schema) => {
    const result = schema.safeParse({ ...BASE, ...NULLABLE_FIELDS });
    expect(result.success).toBe(true);
  });

  it.each([
    ['department update', updateDepartmentFollowupSchema],
    ['fellowship update', updateFellowshipFollowupSchema],
  ])('%s accepts an explicit null on every clearable field', (_name, schema) => {
    const result = schema.safeParse({ ...NULLABLE_FIELDS });
    expect(result.success).toBe(true);
  });

  /**
   * The guard the four tests above rest on. A `.nullable()` that silently
   * became `.optional()` would still pass them when the key is absent, so the
   * key has to be present and null.
   */
  it('rejects a null on a field that is genuinely required', () => {
    const result = createDepartmentFollowupSchema.safeParse({
      ...BASE,
      contactMethod: null,
    });
    expect(result.success).toBe(false);
  });
});
