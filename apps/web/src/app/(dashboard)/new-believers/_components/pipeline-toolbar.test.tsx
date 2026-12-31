import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PipelineToolbar } from './pipeline-toolbar';

const defaultProps = {
  search: '',
  onSearchChange: vi.fn(),
  filterStage: '' as const,
  onFilterStageChange: vi.fn(),
  sortBy: 'date-added' as const,
  onSortChange: vi.fn(),
  countsByStage: { enrolled: 2, 'session-1': 1 } as Record<string, number>,
  totalCount: 3,
  visibleCount: 3,
};

describe('PipelineToolbar', () => {
  it('fires onSearchChange when typing in the search input', () => {
    const onSearchChange = vi.fn();
    render(<PipelineToolbar {...defaultProps} onSearchChange={onSearchChange} />);
    const input = screen.getByLabelText(/Search enrollments/i);
    fireEvent.change(input, { target: { value: 'ada' } });
    expect(onSearchChange).toHaveBeenCalledWith('ada');
  });

  it('fires onSortChange when a sort tab is clicked', () => {
    const onSortChange = vi.fn();
    render(<PipelineToolbar {...defaultProps} onSortChange={onSortChange} />);
    fireEvent.click(screen.getByRole('tab', { name: /Name/ }));
    expect(onSortChange).toHaveBeenCalledWith('name');
  });

  it('marks the active sort tab with aria-selected=true', () => {
    render(<PipelineToolbar {...defaultProps} sortBy="last-activity" />);
    expect(
      screen.getByRole('tab', { name: /Last Activity/ }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('tab', { name: /Date Added/ }),
    ).toHaveAttribute('aria-selected', 'false');
  });

  it('fires onFilterStageChange when a stage chip is clicked', () => {
    const onFilterStageChange = vi.fn();
    render(<PipelineToolbar {...defaultProps} onFilterStageChange={onFilterStageChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Session 1/ }));
    expect(onFilterStageChange).toHaveBeenCalledWith('session-1');
  });

  it('clears the stage filter when the active chip is clicked again', () => {
    const onFilterStageChange = vi.fn();
    render(
      <PipelineToolbar
        {...defaultProps}
        filterStage="session-1"
        onFilterStageChange={onFilterStageChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Session 1/ }));
    expect(onFilterStageChange).toHaveBeenCalledWith('');
  });

  it('renders the select controls only when canBulkSelect and rows exist', () => {
    const onSelectAll = vi.fn();
    const onDeselectAll = vi.fn();
    const { rerender } = render(
      <PipelineToolbar
        {...defaultProps}
        canBulkSelect
        hasSelection={false}
        onSelectAllVisible={onSelectAll}
        onDeselectAll={onDeselectAll}
      />,
    );
    expect(screen.getByRole('button', { name: 'Select these 3' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Deselect All/ })).not.toBeInTheDocument();

    rerender(
      <PipelineToolbar
        {...defaultProps}
        canBulkSelect
        hasSelection
        onSelectAllVisible={onSelectAll}
        onDeselectAll={onDeselectAll}
      />,
    );
    expect(screen.getByRole('button', { name: /Deselect All/ })).toBeInTheDocument();
  });

  it('does not render the select control when canBulkSelect is false', () => {
    render(<PipelineToolbar {...defaultProps} canBulkSelect={false} />);
    expect(screen.queryByRole('button', { name: /Select these/ })).not.toBeInTheDocument();
  });

  /**
   * The chips are stage filters, so their counts have to be the pipeline's,
   * not the loaded page's. They used to be fed a count of the rows on screen
   * after the search box had narrowed them, which meant a chip offered a
   * number and the server then answered with a different one.
   */
  it('shows the pipeline figures on the chips, not what is on screen', () => {
    render(
      <PipelineToolbar
        {...defaultProps}
        countsByStage={{ 'session-1': 120, integrated: 212 }}
        totalCount={412}
        visibleCount={60}
      />,
    );
    expect(screen.getByRole('button', { name: /Session 1.*120/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /All.*412/ })).toBeInTheDocument();
  });

  /**
   * And the select button is the other way round: it acts on what is loaded,
   * so it must say that number and not the pipeline's.
   */
  it('names the on-screen count on the select button, not the pipeline total', () => {
    render(
      <PipelineToolbar
        {...defaultProps}
        canBulkSelect
        onSelectAllVisible={vi.fn()}
        totalCount={412}
        visibleCount={60}
      />,
    );
    expect(screen.getByRole('button', { name: 'Select these 60' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Select these 412/ })).not.toBeInTheDocument();
  });
});
