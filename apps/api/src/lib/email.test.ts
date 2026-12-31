import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { emailField, normaliseEmail } from './email';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('emailField', () => {
  const schema = z.object({ email: emailField() });

  it('lowercases, so a member who types their address with capitals is found', () => {
    expect(schema.parse({ email: 'Daniel.Bolarinwa@Kharis.ORG' }).email).toBe(
      'daniel.bolarinwa@kharis.org',
    );
  });

  it('trims before validating, so a pasted address with a trailing space is accepted', () => {
    expect(schema.parse({ email: '  daniel@kharis.org ' }).email).toBe('daniel@kharis.org');
  });

  it('still rejects what is not an address', () => {
    expect(() => schema.parse({ email: 'Daniel At Kharis' })).toThrow();
  });

  it('rejects an address past the column length', () => {
    const tooLong = `${'a'.repeat(95)}@kharis.org`;
    expect(() => schema.parse({ email: tooLong })).toThrow();
  });

  it('carries the message the caller passed', () => {
    const custom = z.object({ email: emailField('Enter a valid email address') });
    const result = custom.safeParse({ email: 'nope' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Enter a valid email address');
    }
  });
});

describe('normaliseEmail', () => {
  it('matches what the schema does', () => {
    expect(normaliseEmail('  Daniel@Kharis.ORG ')).toBe('daniel@kharis.org');
  });
});

/**
 * The invariant, not an example of it. Every address that enters this system
 * must be normalised, because the OAuth and Gift Aid lookups already assume
 * stored addresses are lowercase, and one schema that forgets reintroduces
 * the member who cannot sign in. Migration 0079's unique index on
 * `lower(email)` is the second line of defence; this is the first.
 */
describe('no email input bypasses the helper', () => {
  function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') sourceFiles(full, out);
      } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
        out.push(full);
      }
    }
    return out;
  }

  it('no schema validates an address with a bare z.string().email()', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (file.endsWith(join('lib', 'email.ts'))) continue;
      const text = readFileSync(file, 'utf8');
      text.split('\n').forEach((line, i) => {
        if (/z\s*\.\s*string\s*\([^)]*\)[^;]*\.\s*email\s*\(/.test(line)) {
          offenders.push(`${file.slice(SRC.length + 1)}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
