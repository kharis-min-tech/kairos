import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { SEGMENTED_MAX_SEGMENTS, SegmentedControl, Select } from '@kairos/ui-native';

/**
 * `Select` replaces eight hand-rolled `PickerField` + `ValuePickerSheet`
 * pairs, and `SegmentedControl` replaces two copies of the same row.
 *
 * What is worth asserting is not the look, which a test cannot see, but the
 * three behaviours the eight copies got wrong or left out: a dismissed sheet
 * must not clear a value the form already holds, a selected id with no
 * matching option must not render as a raw uuid, and a disabled control must
 * still be readable by a screen reader rather than skipped.
 */

const BRANCHES = [
  { id: 'b1', label: 'Bristol' },
  { id: 'b2', label: 'Chatham' },
  { id: 'b3', label: 'London Central' },
];

describe('Select', () => {
  it('shows the placeholder until something is chosen, then the label', () => {
    function Harness() {
      const [value, setValue] = useState<string | null>(null);
      return (
        <Select
          value={value}
          options={BRANCHES}
          onChange={setValue}
          placeholder="Choose a branch"
          testID="branch"
        />
      );
    }
    render(<Harness />);
    expect(screen.getByText('Choose a branch')).toBeTruthy();

    fireEvent.press(screen.getByTestId('branch'));
    fireEvent.press(screen.getByText('Chatham'));

    expect(screen.getByText('Chatham')).toBeTruthy();
    expect(screen.queryByText('Choose a branch')).toBeNull();
  });

  it('tells the form nothing when the sheet is dismissed without choosing', () => {
    // This pins PickerSheet's contract, not a branch inside Select: the sheet
    // does not report on dismissal, so a form that opened a picker and had it
    // closed again keeps the value it already held. If that contract ever
    // changes, Select would start writing on a cancel and this fails.
    const onChange = jest.fn();
    render(
      <Select
        value="b1"
        options={BRANCHES}
        onChange={onChange}
        placeholder="Choose a branch"
        testID="branch"
      />,
    );
    expect(screen.getByText('Bristol')).toBeTruthy();

    fireEvent.press(screen.getByTestId('branch'));
    fireEvent.press(screen.getByLabelText('Close'));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Bristol')).toBeTruthy();
  });

  it('reports the chosen id once, and closes, on a single-select tap', () => {
    // The other half of the same contract, and the one the eight hand-rolled
    // copies each re-implemented: one tap commits and dismisses.
    const onChange = jest.fn();
    render(
      <Select
        value="b1"
        options={BRANCHES}
        onChange={onChange}
        placeholder="Choose a branch"
        testID="branch"
      />,
    );
    fireEvent.press(screen.getByTestId('branch'));
    fireEvent.press(screen.getByText('London Central'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('b3');
    expect(screen.queryByText('Chatham')).toBeNull();
  });

  it('falls back to the placeholder for a value no option matches', () => {
    // A list still loading, or a value that has since been deactivated. The
    // field must not render the raw id at a member of the congregation.
    render(
      <Select
        value="b9-deleted"
        options={BRANCHES}
        onChange={jest.fn()}
        placeholder="Choose a branch"
      />,
    );
    expect(screen.getByText('Choose a branch')).toBeTruthy();
    expect(screen.queryByText('b9-deleted')).toBeNull();
  });

  it('reports the selection to a screen reader, not just the colour', () => {
    render(
      <Select value="b2" options={BRANCHES} onChange={jest.fn()} placeholder="Choose a branch" />,
    );
    expect(screen.getByLabelText('Choose a branch: Chatham')).toBeTruthy();
  });

  it('passes an empty-string id through, because that is a real choice', () => {
    // `membership/[id]/sessions.tsx` offers "No teacher assigned" as a row.
    // Guarding on truthiness rather than length would drop it silently.
    const onChange = jest.fn();
    render(
      <Select
        value="b1"
        options={[{ id: '', label: 'No branch' }, ...BRANCHES]}
        onChange={onChange}
        placeholder="Choose a branch"
        testID="branch"
      />,
    );
    fireEvent.press(screen.getByTestId('branch'));
    fireEvent.press(screen.getByText('No branch'));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('shows an error under the field', () => {
    render(
      <Select
        value={null}
        options={BRANCHES}
        onChange={jest.fn()}
        placeholder="Choose a branch"
        error="Pick a branch"
      />,
    );
    expect(screen.getByText('Pick a branch')).toBeTruthy();
  });

  it('does not open when disabled', () => {
    render(
      <Select
        value={null}
        options={BRANCHES}
        onChange={jest.fn()}
        placeholder="Choose a branch"
        disabled
        testID="branch"
      />,
    );
    fireEvent.press(screen.getByTestId('branch'));
    expect(screen.queryByText('Bristol')).toBeNull();
  });
});

const SEGMENTS = [
  { value: 'people', label: 'People' },
  { value: 'fellowships', label: 'Fellowships' },
  { value: 'departments', label: 'Departments' },
];

describe('SegmentedControl', () => {
  it('announces which segment is selected', () => {
    render(<SegmentedControl options={SEGMENTS} value="fellowships" onChange={jest.fn()} />);
    const tabs = screen.getAllByRole('tab');
    const selected = tabs.filter((t) => t.props.accessibilityState?.selected);
    expect(selected).toHaveLength(1);
    expect(screen.getByText('Fellowships')).toBeTruthy();
  });

  it('reports a change on tapping another segment', () => {
    const onChange = jest.fn();
    render(<SegmentedControl options={SEGMENTS} value="people" onChange={onChange} />);
    fireEvent.press(screen.getByText('Departments'));
    expect(onChange).toHaveBeenCalledWith('departments');
  });

  it('ignores a tap on the segment already selected', () => {
    const onChange = jest.fn();
    render(<SegmentedControl options={SEGMENTS} value="people" onChange={onChange} />);
    fireEvent.press(screen.getByText('People'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('refuses every segment while the whole control is disabled', () => {
    const onChange = jest.fn();
    render(<SegmentedControl options={SEGMENTS} value="people" onChange={onChange} disabled />);
    fireEvent.press(screen.getByText('Fellowships'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a disabled segment readable rather than hiding it', () => {
    // notification-preferences dims the segments of a security category, which
    // cannot be turned off. The reason has to stay legible, so the segment
    // still renders and still reports itself as a disabled tab.
    render(
      <SegmentedControl
        options={[...SEGMENTS.slice(0, 2), { value: 'locked', label: 'Always on', disabled: true }]}
        value="people"
        onChange={jest.fn()}
      />,
    );
    const locked = screen.getAllByRole('tab').find((t) => t.props.accessibilityState?.disabled);
    expect(locked).toBeTruthy();
    expect(screen.getByText('Always on')).toBeTruthy();
  });

  it('warns when a row carries more segments than fit a phone', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <SegmentedControl
        options={[...SEGMENTS, { value: 'd', label: 'Four' }, { value: 'e', label: 'Five' }]}
        value="people"
        onChange={jest.fn()}
      />,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(String(SEGMENTED_MAX_SEGMENTS)));
    warn.mockRestore();
  });
});
