import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/build/react-navigation/core';
import { alert } from './i18n';

/** Expo Router's bundled navigation hook protects header, system Back and native gestures. */
export function useUnsavedChanges(dirty: boolean) {
  const navigation = useNavigation();
  usePreventRemove(dirty, ({ data }) =>
    alert('Discard unsaved changes?', 'Your changes have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]),
  );
}
