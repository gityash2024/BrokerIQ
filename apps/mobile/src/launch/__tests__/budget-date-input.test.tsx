import React from 'react';
import { BudgetInput } from '@/components/budget-input';
import { AreaInput } from '@/components/area-input';
import { DateEntryInput } from '@/components/date-entry-input';
const { act, create } = require('react-test-renderer');
jest.mock('@/lib/theme', () => ({
  fonts: { body: 'Inter', semibold: 'Inter-Semibold' },
  useTheme: () => ({ c: { fg: '#111', muted: '#777', line: '#ddd', brand: '#55f', surface: '#fff' } }),
}));
jest.mock('lucide-react-native', () => ({ CalendarDays: () => null }));
jest.mock('@react-native-community/datetimepicker', () => ({ __esModule: true, default: () => null, DateTimePickerAndroid: { open: jest.fn() } }));
it('budget keeps large saved amounts exact, offers manual entry, and adjusts Rent by 500', () => {
  let tree: any;
  const change = jest.fn();
  act(() => {
    tree = create(<BudgetInput purpose="RENT" value="700001" onChangeText={change} />);
  });
  expect(change).not.toHaveBeenCalled();
  const manual = tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Enter budget manually' && n.props.onPress)[0];
  act(() => manual.props.onPress());
  const input = tree.root.findAll((n: any) => n.props.placeholder === 'Enter exact amount ₹' && n.props.onChangeText)[0];
  expect(input.props.value).toBe('700001');
  act(() => input.props.onChangeText('900001'));
  expect(change).toHaveBeenLastCalledWith('900001');
  act(() => tree.update(<BudgetInput purpose="RENT" value="10000" onChangeText={change} />));
  const slider = tree.root.findAll((n: any) => n.props.accessibilityRole === 'adjustable' && n.props.onAccessibilityAction)[0];
  act(() => slider.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
  expect(change).toHaveBeenLastCalledWith('10500');
  act(() => tree.unmount());
});
it('manual date entry emits ISO only for valid day/month/year while calendar button stays available', () => {
  let tree: any;
  const change = jest.fn();
  act(() => {
    tree = create(<DateEntryInput label="From date" value="2026-12-02" onChangeText={change} />);
  });
  const input = tree.root.findAll((n: any) => n.props.placeholder === 'DD/MM/YYYY' && n.props.onChangeText)[0];
  expect(input.props.value).toBe('02/12/2026');
  act(() => input.props.onChangeText('31/02/2026'));
  expect(change).not.toHaveBeenCalled();
  act(() => input.props.onChangeText('03/12/2026'));
  expect(change).toHaveBeenLastCalledWith('2026-12-03');
  expect(tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Choose From date' && n.props.onPress).length).toBeGreaterThan(0);
  act(() => tree.unmount());
});
it('area retains an above-range saved value and supports exact manual values plus decimal unit steps', () => {
  let tree: any;
  const change = jest.fn();
  act(() => {
    tree = create(<AreaInput unit="ACRE" value="250.125" onChangeText={change} />);
  });
  expect(change).not.toHaveBeenCalled();
  act(() => tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Enter area manually' && node.props.onPress)[0].props.onPress());
  expect(tree.root.findAll((node: any) => node.props.placeholder === 'Enter exact area' && node.props.onChangeText)[0].props.value).toBe('250.125');
  act(() => tree.update(<AreaInput unit="ACRE" value="0.2" onChangeText={change} />));
  act(() =>
    tree.root
      .findAll((node: any) => node.props.accessibilityRole === 'adjustable' && node.props.onAccessibilityAction)[0]
      .props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }),
  );
  expect(change).toHaveBeenLastCalledWith('0.3');
  act(() => tree.unmount());
});
it('date/time calendar requires both selections, preserves time and leaves cancellation unchanged', () => {
  const { Platform } = require('react-native');
  const { DateTimePickerAndroid } = require('@react-native-community/datetimepicker');
  const prior = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  const change = jest.fn();
  let tree: any;
  try {
    (DateTimePickerAndroid.open as jest.Mock).mockClear();
    act(() => {
      tree = create(<DateEntryInput dateMode="datetime-local" value="2026-12-02T14:30" onChangeText={change} />);
    });
    const calendar = () => tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Choose date' && n.props.onPress)[0];
    act(() => calendar().props.onPress());
    const dateOptions = (DateTimePickerAndroid.open as jest.Mock).mock.calls[0][0];
    act(() => dateOptions.onChange({ type: 'set' }, new Date(2026, 11, 4)));
    expect(change).not.toHaveBeenCalled();
    const timeOptions = (DateTimePickerAndroid.open as jest.Mock).mock.calls[1][0];
    expect(timeOptions.mode).toBe('time');
    expect(timeOptions.value.getHours()).toBe(14);
    act(() => timeOptions.onChange({ type: 'dismissed' }, new Date()));
    expect(change).not.toHaveBeenCalled();
    act(() => timeOptions.onChange({ type: 'set' }, new Date(2026, 11, 4, 16, 45)));
    expect(change).toHaveBeenLastCalledWith('2026-12-04T16:45');
    const input = tree.root.findAll((n: any) => n.props.placeholder === 'DD/MM/YYYY HH:mm' && n.props.onChangeText)[0];
    act(() => input.props.onChangeText('05/12/2026 09:15'));
    expect(change).toHaveBeenLastCalledWith('2026-12-05T09:15');
  } finally {
    act(() => tree?.unmount());
    Object.defineProperty(Platform, 'OS', { configurable: true, value: prior });
  }
});
