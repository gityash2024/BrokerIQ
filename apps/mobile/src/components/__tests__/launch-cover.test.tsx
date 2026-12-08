import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { LaunchCover } from '../launch-cover';
const { act, create } = require('react-test-renderer');
jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement('LaunchImage', props) }));
jest.mock('expo-splash-screen', () => ({ hideAsync: jest.fn().mockResolvedValue(undefined) }));
let tree: any;
beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  jest.spyOn(Animated, 'timing').mockImplementation((_, __) => ({ start: (done: any) => done?.({ finished: true }), stop: jest.fn(), reset: jest.fn() }));
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
async function layoutAndLoad() {
  await act(async () => {
    tree.root.findAll((n: any) => n.props.accessibilityLabel === 'BrokerIQ' && n.props.onLayout)[0].props.onLayout();
    tree.root.findByType('LaunchImage').props.onLoad();
  });
}
it('retains the OS splash until bundled artwork has loaded and laid out', async () => {
  const done = jest.fn();
  await act(async () => {
    tree = create(<LaunchCover ready={false} onComplete={done} />);
  });
  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  await layoutAndLoad();
  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  expect(done).not.toHaveBeenCalled();
  await act(async () => {
    tree.update(<LaunchCover ready onComplete={done} />);
  });
  expect(done).toHaveBeenCalledTimes(1);
  expect(Animated.timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: 0 }));
});
it('cannot finish ahead of artwork, and image failure still releases the launch', async () => {
  const done = jest.fn();
  await act(async () => {
    tree = create(<LaunchCover ready onComplete={done} />);
  });
  expect(done).not.toHaveBeenCalled();
  await act(async () => {
    tree.root.findAll((n: any) => n.props.accessibilityLabel === 'BrokerIQ' && n.props.onLayout)[0].props.onLayout();
    tree.root.findByType('LaunchImage').props.onError();
  });
  expect(SplashScreen.hideAsync).toHaveBeenCalled();
  expect(done).toHaveBeenCalledTimes(1);
});
