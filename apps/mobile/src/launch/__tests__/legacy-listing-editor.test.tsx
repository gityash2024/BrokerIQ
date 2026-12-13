import React from 'react';
import Editor from '../../../app/post-property';
import { listingUpdateSchema } from '@brokeriq/shared';
const { act, create } = require('react-test-renderer');
const mockPatch = jest.fn().mockResolvedValue({ id: 'recorded-listing', status: 'DRAFT' });
const mockRecord = {
  id: 'recorded-listing',
  category: 'RESIDENTIAL',
  propertyType: 'APARTMENT',
  purpose: 'RENT',
  localityId: 'recorded-locality',
  latitude: null,
  longitude: null,
  price: 42000,
  bedrooms: 2,
  superArea: 1200,
  description: 'Recorded draft facts',
  media: [],
  amenities: [],
};
jest.mock('expo-router', () => ({ router: { replace: jest.fn() }, useLocalSearchParams: () => ({ id: 'recorded-listing' }) }));
jest.mock('expo-image', () => ({ Image: 'TestImage' }));
jest.mock('@/lib/image-picker', () => ({}));
jest.mock('expo-image-manipulator', () => ({}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: require('react-native').View },
  FadeInRight: { duration: () => undefined },
  FadeOutLeft: { duration: () => undefined },
  useAnimatedStyle: (fn: any) => fn(),
  withTiming: (value: any) => value,
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: any) => ({
    data:
      queryKey[0] === 'listing-edit'
        ? mockRecord
        : queryKey[0] === 'localities-all'
          ? [{ id: 'recorded-locality', name: 'Sector 46', latitude: 28.445, longitude: 77.05 }]
          : {},
  }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({ api: jest.fn(), patch: (...args: any[]) => mockPatch(...args), post: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { name: 'Recorded broker' }, isBroker: true }) }));
jest.mock('@/lib/hooks', () => ({ showError: jest.fn() }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: {} }) }));
jest.mock('@/lib/config', () => ({ useFlag: (key: string) => key === 'ai_assist' }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').ScrollView }));
jest.mock('@/components/ai-description-preview', () => ({ AiDescriptionPreview: 'TestAiPreview' }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  Chip: 'TestChip',
  Input: 'TestInput',
  Header: 'TestHeader',
  PressableScale: 'TestPressable',
  Row: require('react-native').View,
  Txt: require('react-native').Text,
}));
it('reopens a Draft with null coordinates and sends valid coordinates to AI and explicit Draft save', async () => {
  let tree: any;
  act(() => {
    tree = create(<Editor />);
  });
  const button = (title: string) => tree.root.findAll((n: any) => n.props.title === title && n.props.onPress)[0];
  for (let step = 0; step < 3; step++) act(() => button('आगे').props.onPress());
  const facts = tree.root.findByType('TestAiPreview').props.facts;
  expect(facts.latitude).toBe(28.445);
  expect(facts.longitude).toBe(77.05);
  expect(facts.description).toBe('Recorded draft facts');
  expect(mockPatch).not.toHaveBeenCalled();
  await act(async () => button('Draft').props.onPress());
  expect(mockPatch).toHaveBeenCalledTimes(1);
  const payload = mockPatch.mock.calls[0][1];
  expect(payload.submit).toBe(false);
  expect(payload.latitude).toBe(28.445);
  expect(payload.description).toBe('Recorded draft facts');
  expect(listingUpdateSchema.safeParse(payload).success).toBe(true);
  act(() => tree.unmount());
});
