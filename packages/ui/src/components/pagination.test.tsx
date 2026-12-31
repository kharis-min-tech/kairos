import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Pagination } from './pagination';

describe('Pagination', () => {
  /**
   * The count line is why this component exists. Four web pages had
   * prev/next controls and none said how many rows there were, so a page of
   * fifty looked the same whether fifty was all of them or the first fifty of
   * four hundred. On a screen with a bulk archive action that is the
   * difference between archiving a branch's dormant list and an eighth of it.
   */
  it('says how many rows there are in total, not just how many are shown', () => {
    render(
      <Pagination page={1} totalPages={9} total={412} limit={50} shown={50} onPageChange={() => {}} noun="attendees" />,
    );
    expect(screen.getByText(/Showing 1–50 of 412 attendees/)).toBeInTheDocument();
  });

  it('counts from the right place on a later page', () => {
    render(
      <Pagination page={3} totalPages={9} total={412} limit={50} shown={50} onPageChange={() => {}} />,
    );
    expect(screen.getByText(/Showing 101–150 of 412/)).toBeInTheDocument();
  });

  /**
   * The last page is short, and the row offset must still come from the page
   * SIZE rather than from how many rows this page happens to hold. Computing
   * it from the short count walks the whole range backwards: 12 rows on page
   * 9 reads as 97-108 instead of 401-412.
   */
  it('shortens the last page without moving the range that precedes it', () => {
    render(
      <Pagination page={9} totalPages={9} total={412} limit={50} shown={12} onPageChange={() => {}} />,
    );
    expect(screen.getByText(/Showing 401–412 of 412/)).toBeInTheDocument();
  });

  /** A page that somehow over-reports cannot claim rows past the total. */
  it('never counts past the total', () => {
    render(
      <Pagination page={2} totalPages={2} total={55} limit={50} shown={50} onPageChange={() => {}} />,
    );
    expect(screen.getByText(/Showing 51–55 of 55/)).toBeInTheDocument();
  });

  /** Controls that can only ever be disabled are noise. */
  it('renders nothing when everything fits on one page', () => {
    const { container } = render(
      <Pagination page={1} totalPages={1} total={7} limit={50} shown={7} onPageChange={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('cannot page off either end', async () => {
    const onPageChange = vi.fn();
    const { rerender } = render(
      <Pagination page={1} totalPages={3} total={30} limit={10} shown={10} onPageChange={onPageChange} />,
    );
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

    rerender(
      <Pagination page={3} totalPages={3} total={30} limit={10} shown={10} onPageChange={onPageChange} />,
    );
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('asks for the next and previous page by number', async () => {
    const onPageChange = vi.fn();
    render(
      <Pagination page={2} totalPages={5} total={50} limit={10} shown={10} onPageChange={onPageChange} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(onPageChange.mock.calls).toEqual([[3], [1]]);
  });
});
