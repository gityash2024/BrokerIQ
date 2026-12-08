import React from 'react';
import { useUnsavedChanges } from '../use-unsaved-changes';
import { alert } from '../i18n';
const { act, create } = require('react-test-renderer');
const mockDispatch = jest.fn();
let mockBlocked = false,
  mockBeforeRemove: any,
  tree: any;
jest.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: mockDispatch }) }));
jest.mock('expo-router/build/react-navigation/core', () => ({
  usePreventRemove: (blocked: boolean, callback: any) => {
    mockBlocked = blocked;
    mockBeforeRemove = callback;
  },
}));
jest.mock('../i18n', () => ({ alert: jest.fn() }));
function Form({ dirty }: { dirty: boolean }) {
  useUnsavedChanges(dirty);
  return null;
}
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
it('keeps the original navigation action pending until discard is explicitly selected', () => {
  act(() => {
    tree = create(<Form dirty />);
  });
  expect(mockBlocked).toBe(true);
  const action = { type: 'POP', source: 'editor' };
  act(() => mockBeforeRemove({ data: { action } }));
  expect(mockDispatch).not.toHaveBeenCalled();
  const options = (alert as jest.Mock).mock.calls[0][2];
  expect(options.find((option: any) => option.text === 'Keep editing').style).toBe('cancel');
  act(() => options.find((option: any) => option.text === 'Discard').onPress());
  expect(mockDispatch).toHaveBeenCalledWith(action);
});
it('does not retain the dirty guard after a successful save or a pristine form', () => {
  act(() => {
    tree = create(<Form dirty />);
  });
  act(() => tree.update(<Form dirty={false} />));
  expect(mockBlocked).toBe(false);
  expect(alert).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});
