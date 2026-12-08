import React from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { cancelAnimation, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { NativeBackdrop } from '../native-backdrop';

const { act, create } = require('react-test-renderer');

jest.mock('@/lib/theme', () => ({ useTheme: () => ({ isDark: false }) }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: require('react-native').View }));
jest.mock('expo-image', () => ({ Image: require('react-native').View }));
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: { View: require('react-native').View },
    cancelAnimation: jest.fn(),
    Easing: { ease: 'ease', inOut: jest.fn((easing) => easing) },
    useAnimatedStyle: (factory: () => unknown) => factory(),
    useSharedValue: jest.fn((value) => React.useRef({ value }).current),
    withTiming: jest.fn((value, config) => ({ animation: 'timing', value, config })),
    withRepeat: jest.fn((animation, count, reverse) => ({ animation, count, reverse })),
  };
});

describe('native dust motion lifecycle', () => {
  let tree: any;
  let reduceMotionChanged: (value: boolean) => void;
  let appStateChanged: (state: AppStateStatus) => void;
  const removeAccessibility = jest.fn();
  const removeAppState = jest.fn();
  const initialAppState = AppState.currentState;

  const emitAppState = (state: AppStateStatus) => {
    Object.defineProperty(AppState, 'currentState', { configurable: true, writable: true, value: state });
    appStateChanged(state);
  };
  const mount = async () => {
    await act(async () => {
      tree = create(<NativeBackdrop />);
      await Promise.resolve();
    });
  };
  const drift = () => jest.mocked(useSharedValue).mock.results[0].value;

  beforeEach(() => {
    jest.clearAllMocks();
    tree = undefined;
    Object.defineProperty(AppState, 'currentState', { configurable: true, writable: true, value: 'active' });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    // Jest exposes only the last RN overload; this component subscribes to the boolean event.
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((event: string, listener: (value: boolean) => void) => {
      expect(event).toBe('reduceMotionChanged');
      reduceMotionChanged = listener;
      return { remove: removeAccessibility };
    }) as any);
    jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
      expect(event).toBe('change');
      appStateChanged = listener as (state: AppStateStatus) => void;
      return { remove: removeAppState };
    });
  });

  afterEach(() => {
    act(() => tree?.unmount());
    jest.restoreAllMocks();
    Object.defineProperty(AppState, 'currentState', { configurable: true, writable: true, value: initialAppState });
  });

  it('stays static until the accessibility preference is known', async () => {
    let resolvePreference!: (value: boolean) => void;
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockReturnValue(
      new Promise((resolve) => {
        resolvePreference = resolve;
      }),
    );
    await mount();
    expect(withRepeat).not.toHaveBeenCalled();
    expect(drift().value).toBe(0);
    await act(async () => {
      resolvePreference(false);
      await Promise.resolve();
    });
    expect(withRepeat).toHaveBeenCalledTimes(1);
  });

  it('animates only in the foreground and cancels when the app backgrounds', async () => {
    await mount();
    expect(withTiming).toHaveBeenCalledWith(1, expect.objectContaining({ duration: 18000 }));
    expect(withRepeat).toHaveBeenCalledWith(expect.any(Object), -1, true);
    expect(drift().value).not.toBe(0);
    const cancelledBeforeBackground = jest.mocked(cancelAnimation).mock.calls.length;
    act(() => emitAppState('background'));
    expect(jest.mocked(cancelAnimation).mock.calls.length).toBeGreaterThan(cancelledBeforeBackground);
    expect(cancelAnimation).toHaveBeenLastCalledWith(drift());
    expect(drift().value).toBe(0);
    expect(withRepeat).toHaveBeenCalledTimes(1);
    act(() => emitAppState('active'));
    expect(withRepeat).toHaveBeenCalledTimes(2);
  });

  it('respects reduced motion initially and when the setting changes', async () => {
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(true);
    await mount();
    expect(withRepeat).not.toHaveBeenCalled();
    expect(drift().value).toBe(0);
    act(() => reduceMotionChanged(false));
    expect(withRepeat).toHaveBeenCalledTimes(1);
    act(() => reduceMotionChanged(true));
    expect(drift().value).toBe(0);
    act(() => emitAppState('background'));
    act(() => emitAppState('active'));
    expect(withRepeat).toHaveBeenCalledTimes(1);
  });

  it('keeps the background static if accessibility lookup fails', async () => {
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockRejectedValue(new Error('Accessibility service unavailable'));
    await mount();
    expect(withRepeat).not.toHaveBeenCalled();
    expect(drift().value).toBe(0);
  });

  it('removes subscriptions and cancels animation on unmount, including a late preference response', async () => {
    let resolvePreference!: (value: boolean) => void;
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockReturnValue(
      new Promise((resolve) => {
        resolvePreference = resolve;
      }),
    );
    await mount();
    act(() => tree.unmount());
    tree = undefined;
    expect(removeAccessibility).toHaveBeenCalledTimes(1);
    expect(removeAppState).toHaveBeenCalledTimes(1);
    expect(cancelAnimation).toHaveBeenLastCalledWith(drift());
    await act(async () => {
      resolvePreference(false);
      await Promise.resolve();
    });
    expect(withRepeat).not.toHaveBeenCalled();
  });
});
