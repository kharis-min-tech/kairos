import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { SHEET_COLUMNS } from './types';

const templatePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../database/onboarding/template/BuildOnboardingSheet.template.gs',
);

describe('Google Sheet template', () => {
  it('exports exactly the columns the validator and loader expect', () => {
    const source = readFileSync(templatePath, 'utf8');
    const ctx: { __tabs?: { file: string; columns: { key: string }[] }[] } = {};
    runInNewContext(`${source}\n;this.__tabs = TABS;`, ctx);

    const exported = Object.fromEntries(ctx.__tabs!.map((t) => [t.file, t.columns.map((c) => c.key)]));
    expect(exported).toEqual(SHEET_COLUMNS);
  });
});
