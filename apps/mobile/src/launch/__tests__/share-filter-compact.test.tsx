import React from 'react';
import { ShareInventoryFilterFields } from '@/components/share-inventory-filters';
const { create, act } = require('react-test-renderer');
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'owner', organization: { id: 'firm' } } }) }));
jest.mock('@/lib/api', () => ({ api: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [{ sector: 'Sector 51' }, { sector: 'Sector 57' }] }) }));
jest.mock('@/ui', () => {
  const React = require('react');
  return Object.fromEntries(['Button', 'Input', 'Txt', 'Chip'].map((name) => [name, (props: any) => React.createElement(name, props)]));
});
jest.mock('../form', () => ({ ChoiceField: (props: any) => require('react').createElement('ChoiceField', props) }));
it('keeps multi-select filters, selection counts and full-width expanded choices functional in compact layout', () => {
  let tree: any;
  const onChange = jest.fn();
  const value = { purposes: ['RENT'], sectors: ['Sector 51'] };
  act(() => {
    tree = create(<ShareInventoryFilterFields value={value} onChange={onChange} />);
  });
  const button = (title: string) => tree.root.findAllByType('Button').find((node: any) => node.props.title === title);
  act(() => button('Sector / locality (1) ▾').props.onPress());
  act(() => button('Select all').props.onPress());
  expect(onChange).toHaveBeenLastCalledWith({ ...value, sectors: ['Sector 51', 'Sector 57'] });
  act(() =>
    tree.root
      .findAllByType('Input')
      .find((node: any) => node.props.label === 'Minimum budget ₹')
      .props.onChangeText('10500'),
  );
  expect(onChange).toHaveBeenLastCalledWith({ ...value, minBudget: '10500' });
  act(() => button('Clear').props.onPress());
  expect(onChange).toHaveBeenLastCalledWith({ ...value, sectors: [] });
  act(() => tree.unmount());
});
