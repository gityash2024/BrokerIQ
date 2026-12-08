import React from 'react';
import { CompactFilterGrid } from '@/components/compact-filter-grid';
import { useCompactFilters } from '@/lib/filter-density';
const { act, create } = require('react-test-renderer');
function Field({ label, onPress }: { label: string; onPress: () => void }) {
  const compact = useCompactFilters();
  return React.createElement('filter-field', { label, compact, onPress });
}
function fieldsVisibleForTest() {
  return false;
}
it('retains nested, conditional and array fields and their callbacks without changing unrelated forms', () => {
  const change = jest.fn();
  const showHidden = fieldsVisibleForTest();
  let tree: any;
  act(() => {
    tree = create(
      <>
        <Field label="Edit form" onPress={change} />
        <CompactFilterGrid>
          <Field label="Budget" onPress={() => change('budget')} />
          <>
            {['Area', 'Date'].map((label) => (
              <Field key={label} label={label} onPress={() => change(label)} />
            ))}
          </>
          {showHidden && <Field label="Hidden" onPress={change} />}
        </CompactFilterGrid>
      </>,
    );
  });
  const fields = tree.root.findAllByType('filter-field');
  expect(fields.map((field: any) => field.props.label)).toEqual(['Edit form', 'Budget', 'Area', 'Date']);
  expect(fields.map((field: any) => (field.props.compact ? 'compact' : 'normal'))).toEqual(['normal', 'compact', 'compact', 'compact']);
  act(() => fields[2].props.onPress());
  expect(change).toHaveBeenCalledWith('Area');
  act(() => tree.unmount());
});
