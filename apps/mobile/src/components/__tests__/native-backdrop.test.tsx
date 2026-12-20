import React from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { NativeBackdrop } from '../native-backdrop';

const { act, create } = require('react-test-renderer');
let mockIsDark = false;
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ isDark: mockIsDark }) }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'BackdropGradient' }));
jest.mock('expo-image', () => ({ Image: 'BackdropImage' }));

it.each([false, true])('keeps the decorative layer static and non-interactive (dark=%s)', (dark) => {
  mockIsDark = dark;
  const subscribe = jest.spyOn(AppState, 'addEventListener');
  let tree: any;
  try {
    act(() => {
      tree = create(<NativeBackdrop />);
    });
    const backdrop = tree.root.findAllByType(View)[0];
    expect(backdrop.props.pointerEvents).toBe('none');
    expect(backdrop.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(StyleSheet.flatten(backdrop.props.style)).not.toHaveProperty('transform');
    expect(tree.root.findByType(LinearGradient).props.colors[0]).toBe(dark ? '#18152F' : '#EEE9FF');
    expect(tree.root.findByType(Image).props.source).toBeDefined();
    expect(subscribe).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    subscribe.mockRestore();
  }
});
