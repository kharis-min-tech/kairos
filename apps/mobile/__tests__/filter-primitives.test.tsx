import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import {
  CHIP_MAX_VALUES,
  Chip,
  ChipRow,
  FilterBar,
  FilterGroup,
  FilterRow,
  FilterSheet,
  PickerSheet,
  SearchInput,
} from '@kairos/ui-native';

/**
 * The filter primitives, which replace sixteen hand-rolled chip blocks, six
 * search boxes and four segmented controls.
 *
 * Most of what is worth asserting here is not the look, which a test cannot
 * see, but the two guards that exist to stop the duplication coming back: a
 * chip row that goes past eight values, and a collapsed bar that hides a
 * filter without naming it. Both warn, and both warnings are tested, because
 * a guard nobody has watched fire is a comment.
 */

describe('Chip', () => {
  it('announces its selected state rather than relying on colour', () => {
    render(
      <>
        <Chip label="Active" selected onPress={() => {}} />
        <Chip label="Dormant" onPress={() => {}} />
      </>,
    );

    expect(screen.getByLabelText('Active').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByLabelText('Dormant').props.accessibilityState).toMatchObject({
      selected: false,
    });
  });

  it('fires on press, and does not when disabled', () => {
    const live = jest.fn();
    const dead = jest.fn();
    render(
      <>
        <Chip label="Ushers" onPress={live} />
        <Chip label="Choir" onPress={dead} disabled />
      </>,
    );

    fireEvent.press(screen.getByLabelText('Ushers'));
    fireEvent.press(screen.getByLabelText('Choir'));

    expect(live).toHaveBeenCalledTimes(1);
    expect(dead).not.toHaveBeenCalled();
  });

  it('shows a count alongside the label', () => {
    render(<Chip label="Needs follow-up" count={12} onPress={() => {}} />);
    expect(screen.getByText('12')).toBeTruthy();
  });
});

describe('ChipRow', () => {
  it('warns past the eight-value rule, which is when the control is wrong', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    render(
      <ChipRow>
        {Array.from({ length: CHIP_MAX_VALUES + 1 }, (_, i) => (
          <Chip key={i} label={`Department ${i}`} onPress={() => {}} />
        ))}
      </ChipRow>,
    );

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('over CHIP_MAX_VALUES'));
    warn.mockRestore();
  });

  it('stays quiet at the limit', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    render(
      <ChipRow>
        {Array.from({ length: CHIP_MAX_VALUES }, (_, i) => (
          <Chip key={i} label={`Status ${i}`} onPress={() => {}} />
        ))}
      </ChipRow>,
    );

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('SearchInput', () => {
  it('offers a clear button only once something is typed', () => {
    function Harness() {
      const [v, setV] = useState('');
      return <SearchInput value={v} onChangeText={setV} placeholder="Search members" />;
    }
    render(<Harness />);

    expect(screen.queryByLabelText('Clear search')).toBeNull();

    fireEvent.changeText(screen.getByPlaceholderText('Search members'), 'grace');
    expect(screen.getByDisplayValue('grace')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Clear search'));
    expect(screen.getByPlaceholderText('Search members').props.value).toBe('');
  });
});

describe('FilterBar', () => {
  const base = {
    search: '',
    onSearchChange: () => {},
    activeCount: 0,
    onOpenFilters: () => {},
    onClear: () => {},
  };

  it('badges the number of filters on and names them', () => {
    render(<FilterBar {...base} activeCount={2} activeSummary="Active, Ushers" />);

    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('Active, Ushers')).toBeTruthy();
    expect(screen.getByLabelText('Filters, 2 on')).toBeTruthy();
  });

  it('warns when it would hide a filter without saying what is on', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    render(<FilterBar {...base} activeCount={1} />);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no activeSummary'));
    warn.mockRestore();
  });

  it('offers Clear only once something is on', () => {
    const { rerender } = render(<FilterBar {...base} />);
    expect(screen.queryByTestId('filter-bar-clear')).toBeNull();

    rerender(<FilterBar {...base} search="gra" />);
    expect(screen.getByTestId('filter-bar-clear')).toBeTruthy();
  });

  it('hides the Filters button on a search-only screen', () => {
    render(<FilterBar {...base} showFilters={false} />);
    expect(screen.queryByTestId('filter-bar-open')).toBeNull();
    expect(screen.getByTestId('filter-bar-search')).toBeTruthy();
  });
});

describe('FilterSheet', () => {
  it('puts the result count on the apply button, and agrees with itself about one', () => {
    const { rerender } = render(
      <FilterSheet
        open
        onClose={() => {}}
        resultCount={42}
        resultNoun={{ one: 'member', many: 'members' }}
      >
        <Text>body</Text>
      </FilterSheet>,
    );
    expect(screen.getByText('Show 42 members')).toBeTruthy();

    rerender(
      <FilterSheet
        open
        onClose={() => {}}
        resultCount={1}
        resultNoun={{ one: 'member', many: 'members' }}
      >
        <Text>body</Text>
      </FilterSheet>,
    );
    expect(screen.getByText('Show 1 member')).toBeTruthy();
  });

  it('falls back to a plain label while the count is unknown', () => {
    render(
      <FilterSheet open onClose={() => {}}>
        <Text>body</Text>
      </FilterSheet>,
    );
    expect(screen.getByText('Show results')).toBeTruthy();
  });

  it('applies by closing, so there is one way out rather than two', () => {
    const onClose = jest.fn();
    render(
      <FilterSheet open onClose={onClose}>
        <Text>body</Text>
      </FilterSheet>,
    );

    fireEvent.press(screen.getByTestId('filter-apply'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers Clear all only when the caller can clear', () => {
    const onClearAll = jest.fn();
    const { rerender } = render(
      <FilterSheet open onClose={() => {}}>
        <Text>body</Text>
      </FilterSheet>,
    );
    expect(screen.queryByTestId('filter-clear-all')).toBeNull();

    rerender(
      <FilterSheet open onClose={() => {}} onClearAll={onClearAll}>
        <Text>body</Text>
      </FilterSheet>,
    );
    fireEvent.press(screen.getByTestId('filter-clear-all'));
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });
});

describe('FilterRow', () => {
  it('states its current value, which is what earns it the right to hide the options', () => {
    const onPress = jest.fn();
    render(<FilterRow label="Group" value="Ushers" onPress={onPress} active />);

    expect(screen.getByLabelText('Group: Ushers')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Group: Ushers'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('FilterGroup', () => {
  it('labels the chips under it', () => {
    render(
      <FilterGroup label="Status">
        <Chip label="Active" onPress={() => {}} />
      </FilterGroup>,
    );
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByLabelText('Active')).toBeTruthy();
  });
});

describe('PickerSheet', () => {
  const OPTIONS = [
    { id: 'ushers', label: 'Ushers', meta: 'Department' },
    { id: 'choir', label: 'Choir', meta: 'Department' },
    { id: 'hope', label: 'Hope Fellowship', meta: 'Fellowship' },
  ];

  it('single select commits on tap and closes, because the choice is complete', () => {
    const onChange = jest.fn();
    const onClose = jest.fn();
    render(
      <PickerSheet
        open
        onClose={onClose}
        title="Branch"
        options={OPTIONS}
        selectedIds={['choir']}
        onChange={onChange}
        testID="p"
      />,
    );

    fireEvent.press(screen.getByTestId('p-option-ushers'));

    expect(onChange).toHaveBeenCalledWith(['ushers']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('multi select toggles and stays open, because the choice is not complete', () => {
    const onChange = jest.fn();
    const onClose = jest.fn();
    render(
      <PickerSheet
        open
        multiple
        onClose={onClose}
        title="Group"
        options={OPTIONS}
        selectedIds={['ushers']}
        onChange={onChange}
        testID="p"
      />,
    );

    fireEvent.press(screen.getByTestId('p-option-choir'));
    expect(onChange).toHaveBeenCalledWith(['ushers', 'choir']);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('p-option-ushers'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('announces each row as a checkbox or a radio, with its state', () => {
    render(
      <PickerSheet
        open
        multiple
        onClose={() => {}}
        title="Group"
        options={OPTIONS}
        selectedIds={['ushers']}
        onChange={() => {}}
        testID="p"
      />,
    );

    const picked = screen.getByTestId('p-option-ushers');
    expect(picked.props.accessibilityRole).toBe('checkbox');
    expect(picked.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('p-option-choir').props.accessibilityState).toMatchObject({
      checked: false,
    });
  });

  it('searches the options already in hand', () => {
    render(
      <PickerSheet
        open
        searchable
        onClose={() => {}}
        title="Group"
        options={OPTIONS}
        selectedIds={[]}
        onChange={() => {}}
        testID="p"
      />,
    );

    expect(screen.getByTestId('p-option-choir')).toBeTruthy();

    fireEvent.changeText(screen.getByTestId('p-search'), 'hope');

    expect(screen.getByTestId('p-option-hope')).toBeTruthy();
    expect(screen.queryByTestId('p-option-choir')).toBeNull();
  });

  it('says what was searched for when nothing matches', () => {
    render(
      <PickerSheet
        open
        searchable
        onClose={() => {}}
        title="Group"
        options={OPTIONS}
        selectedIds={[]}
        onChange={() => {}}
        testID="p"
      />,
    );

    fireEvent.changeText(screen.getByTestId('p-search'), 'drama');
    expect(screen.getByText('Nothing matched "drama".')).toBeTruthy();
  });

  it('ignores a disabled option', () => {
    const onChange = jest.fn();
    render(
      <PickerSheet
        open
        onClose={() => {}}
        title="Group"
        options={[{ id: 'ushers', label: 'Ushers', disabled: true }]}
        selectedIds={[]}
        onChange={onChange}
        testID="p"
      />,
    );

    fireEvent.press(screen.getByTestId('p-option-ushers'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
