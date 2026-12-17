/**
 * Minimal RFC 4180 CSV reader (quoted fields, escaped quotes, CRLF, BOM).
 * Branch sheets are small, so a dependency-free parser is enough.
 */

export interface Row {
  /** 1-based spreadsheet row number (header = 1), so messages match the sheet. */
  line: number;
  /** Trimmed cell values keyed by lower-cased header. */
  v: Record<string, string>;
}

export interface Table {
  headers: string[];
  rows: Row[];
}

export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    out.push(row);
  }
  return out;
}

/**
 * Parse a CSV into rows keyed by header. Blank rows are skipped (but still
 * counted for line numbers) and columns starting with "_" are informational.
 */
export function parseTable(text: string): Table {
  const raw = parseCsv(text);
  const headerRow = raw[0] ?? [];
  const headers = headerRow.map((h) => h.trim().toLowerCase());
  const rows: Row[] = [];

  raw.slice(1).forEach((cells, idx) => {
    if (cells.every((c) => c.trim() === '')) return;
    const v: Record<string, string> = {};
    headers.forEach((h, col) => {
      if (h === '' || h.startsWith('_')) return;
      v[h] = (cells[col] ?? '').trim();
    });
    rows.push({ line: idx + 2, v });
  });

  return { headers, rows };
}
