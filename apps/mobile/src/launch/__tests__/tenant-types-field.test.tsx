import React from 'react';
import { NativeTenantTypes } from '../property-extras';
const { create, act } = require('react-test-renderer');
jest.mock('@/ui', () => ({
  Button: (props: any) => require('react').createElement('button', props),
  Txt: (props: any) => require('react').createElement('text', props),
  Chip: (props: any) => require('react').createElement('chip', props),
  Input: (props: any) => require('react').createElement('input', props),
}));
jest.mock('../property-media', () => ({ NativePropertyMedia: () => null }));
jest.mock('../property-date-field', () => ({ PropertyDateField: () => null }));
jest.mock('../form', () => ({ ChoiceField: () => null }));
let tree: any;
afterEach(() => act(() => tree?.unmount()));
it('starts from legacy single choice and allows multiple choices with explicit deselection', () => {
  const changed = jest.fn();
  act(() => {
    tree = create(<NativeTenantTypes details={{ tenantType: 'FAMILY' }} onChange={changed} />);
  });
  const chip = (label: string) => tree.root.findAllByType('chip').find((node: any) => node.props.label === label);
  expect(chip('FAMILY').props.active).toBe(true);
  act(() => chip('GIRLS').props.onPress());
  expect(changed).toHaveBeenLastCalledWith(['FAMILY', 'GIRLS']);
  act(() => {
    tree.update(<NativeTenantTypes details={{ tenantTypes: ['FAMILY', 'GIRLS'] }} onChange={changed} />);
  });
  act(() => chip('FAMILY').props.onPress());
  expect(changed).toHaveBeenLastCalledWith(['GIRLS']);
  act(() => chip('ANY').props.onPress());
  expect(changed).toHaveBeenLastCalledWith(['ANY']);
});
it('keeps unknown historical text intact until an explicit choice and exposes all six existing options', () => {
  const changed = jest.fn();
  act(() => {
    tree = create(<NativeTenantTypes details={{ tenantType: 'Legacy private owner text' }} onChange={changed} disabled />);
  });
  const chips = tree.root.findAllByType('chip');
  expect(chips.map((node: any) => node.props.label)).toEqual(['FAMILY', 'BACHELORS', 'GIRLS', 'BOYS', 'COMPANY', 'ANY']);
  expect(chips.every((node: any) => !node.props.active && node.props.disabled)).toBe(true);
  expect(changed).not.toHaveBeenCalled();
});
