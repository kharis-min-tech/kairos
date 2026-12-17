import { describe, expect, it } from 'vitest';
import { parseCsv, parseTable } from './csv';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas, CRLF and a BOM', () => {
    const text = '\ufeffa,b\r\n"x, y","say ""hi"""\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });

  it('keeps newlines inside quoted cells', () => {
    expect(parseCsv('a\n"line1\nline2"\n')[1]).toEqual(['line1\nline2']);
  });
});

describe('parseTable', () => {
  it('keys by lower-cased header, trims, ignores _columns and blank rows, keeps sheet row numbers', () => {
    const t = parseTable('First_Name, Email ,_note\nAda, ADA@x.io ,ignore\n,,\nBen,ben@x.io,\n');
    expect(t.rows).toEqual([
      { line: 2, v: { first_name: 'Ada', email: 'ADA@x.io' } },
      { line: 4, v: { first_name: 'Ben', email: 'ben@x.io' } },
    ]);
  });
});
