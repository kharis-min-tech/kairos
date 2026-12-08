import { describe, expect, it } from 'vitest';
import { listProgramsQuerySchema, listSoulsQuerySchema } from './schemas';

describe('outreach query booleans', () => {
  it('distinguishes active, completed and all programs', () => {
    expect(listProgramsQuerySchema.parse({ isCompleted: 'false' }).isCompleted).toBe(false);
    expect(listProgramsQuerySchema.parse({ isCompleted: 'true' }).isCompleted).toBe(true);
    expect(listProgramsQuerySchema.parse({}).isCompleted).toBeUndefined();
  });

  it('does not enable the overdue filter for a false query value', () => {
    expect(listSoulsQuerySchema.parse({ overdueOnly: 'false' }).overdueOnly).toBe(false);
    expect(listSoulsQuerySchema.parse({ overdueOnly: 'true' }).overdueOnly).toBe(true);
  });
});
