'use client';

export interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  /**
   * The page SIZE. The row offset is derived from this, not from `shown`:
   * the last page is short, and counting from the short number walks the
   * whole range backwards.
   */
  limit: number;
  /** How many rows this page is actually showing. */
  shown: number;
  onPageChange: (page: number) => void;
  /** What the rows are, for the count line: "412 attendees". */
  noun?: string;
  disabled?: boolean;
}

/**
 * Prev / page-of / next, with the count line that makes truncation visible.
 *
 * The count line is the point of this component, not decoration. Four web
 * pages hand-rolled prev/next controls and none of them said how many rows
 * there were in total, so a screen showing fifty rows looked identical
 * whether fifty was all of them or the first fifty of four hundred. On a
 * screen with a bulk action that difference is the difference between
 * archiving a branch's dormant list and archiving an eighth of it.
 *
 * Renders nothing when everything fits on one page: controls that can only
 * ever be disabled are noise.
 */
export function Pagination({
  page,
  totalPages,
  total,
  limit,
  shown,
  onPageChange,
  noun = 'rows',
  disabled = false,
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const first = total === 0 ? 0 : (page - 1) * Math.max(limit, 1) + 1;
  const last = Math.min(first + shown - 1, total);

  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-4 pt-2 text-sm"
    >
      <p className="text-muted-foreground">
        Showing {first}&ndash;{last} of {total} {noun}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={disabled || page <= 1}
          className="rounded-md border border-border px-3 py-1.5 font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-muted-foreground" aria-live="polite">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={disabled || page >= totalPages}
          className="rounded-md border border-border px-3 py-1.5 font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </nav>
  );
}
