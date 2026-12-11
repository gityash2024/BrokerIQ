import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { LIST_JUMP_IDLE_MS, ListJumpControls, resultPage, useListJump } from '@/components/list-jump';
const { act, create } = require('react-test-renderer');
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#eee', surface: '#fff', brand: '#6040cc' } }) }));
jest.mock('@/lib/i18n', () => ({ useT: () => (value: string) => value }));
jest.mock('lucide-react-native', () => ({ ArrowDownToLine: () => null, ArrowUpToLine: () => null, MoveVertical: () => null }));
jest.mock('@/ui', () => ({ Txt: require('react-native').Text }));
let current: ReturnType<typeof useListJump>;
function Harness() {
  current = useListJump();
  return null;
}
const event = { nativeEvent: { contentOffset: { y: 1200 }, layoutMeasurement: { height: 600 } } } as any;
let tree: any;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});
it('reveals during deep scrolling, resets the idle deadline, and hides after 1.5 seconds', async () => {
  await act(async () => {
    tree = create(<Harness />);
  });
  act(() => current.measure(event));
  expect(current.visible).toBe(true);
  act(() => jest.advanceTimersByTime(1000));
  act(() => current.measure(event));
  act(() => jest.advanceTimersByTime(1000));
  expect(current.visible).toBe(true);
  act(() => jest.advanceTimersByTime(LIST_JUMP_IDLE_MS - 1000));
  expect(current.visible).toBe(false);
});
it('does not remove a pressed/focused control mid-interaction and cleans timers on reset', async () => {
  await act(async () => {
    tree = create(<Harness />);
  });
  act(() => current.measure(event));
  act(() => current.hold());
  act(() => jest.advanceTimersByTime(4000));
  expect(current.visible).toBe(true);
  act(() => current.release());
  act(() => jest.advanceTimersByTime(1499));
  expect(current.visible).toBe(true);
  act(() => current.reset());
  expect(current.visible).toBe(false);
  expect(jest.getTimerCount()).toBe(0);
});
it('does not hide a keyboard-focused target when its pointer press ends', async () => {
  await act(async () => {
    tree = create(<Harness />);
  });
  act(() => current.measure(event));
  act(() => current.hold()); // keyboard focus
  act(() => current.hold()); // pointer press
  act(() => current.release()); // pointer release, focus remains
  act(() => jest.advanceTimersByTime(5000));
  expect(current.visible).toBe(true);
  act(() => current.release()); // blur
  act(() => jest.advanceTimersByTime(LIST_JUMP_IDLE_MS));
  expect(current.visible).toBe(false);
});
it('keeps controls discoverable for screen readers instead of timing out an active target', async () => {
  (AccessibilityInfo.isScreenReaderEnabled as jest.Mock).mockResolvedValue(true);
  await act(async () => {
    tree = create(<Harness />);
  });
  act(() => current.measure(event));
  act(() => jest.advanceTimersByTime(5000));
  expect(current.visible).toBe(true);
});
it('preserves top/middle/bottom destinations and 44dp controls', () => {
  const jump = jest.fn();
  act(() => {
    tree = create(<ListJumpControls onJump={jump} />);
  });
  const controls = ['Start of results', 'Middle of results', 'End of results'].map((accessibilityLabel) => tree.root.findByProps({ accessibilityLabel }));
  expect(controls).toHaveLength(3);
  for (const control of controls) {
    expect(control.props.style.width).toBe(44);
    act(() => control.props.onPress());
  }
  expect(jump.mock.calls).toEqual([['top'], ['middle'], ['bottom']]);
  expect([resultPage('top', 11), resultPage('middle', 11), resultPage('bottom', 11)]).toEqual([1, 6, 11]);
});
