import React from 'react';
import { NativeInventoryOverview } from '../inventory-overview';
const { act, create } = require('react-test-renderer');
const mockQuery = jest.fn(() => ({ data: { generatedAt: '2026-12-02T02:00:00Z', cells: [{ sector: 'Sector 45', purpose: 'RENT', category: 'RESIDENTIAL', bhk: 2, count: 3, minPrice: 30000, maxPrice: 40000 }], locations: [] } }));
jest.mock('@tanstack/react-query', () => ({ useQuery: (options: any) => { mockOptions.push(options); return mockQuery(); } }));
const mockOptions: any[] = [];
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'broker', role: 'BROKER_ADMIN', organization: { id: 'firm' } } }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: {}, isDark: false }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ app: { siteUrl: 'https://brokeriq.example' } }) }));
jest.mock('@/lib/api', () => ({ api: jest.fn(), API_URL: 'https://api.example/api', qs: () => '' }));
jest.mock('@/lib/hooks', () => ({ useDebounced: (value: any) => value }));
jest.mock('react-native-webview', () => ({ WebView: (props: any) => require('react').createElement('WebView', props) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../form', () => ({ ChoiceField: () => null }));
jest.mock('../screen', () => ({ NativeCard: require('react-native').View }));
jest.mock('@/ui', () => { const { View, Text, Pressable } = require('react-native'); return { Txt: Text, Input: View, ErrorView: View, Sheet: View, Chip: View, Button: ({ title, ...props }: any) => <Pressable {...props}><Text>{title}</Text></Pressable> }; });
it('starts closed with no overview fetch/map, opens on request and removes the map when closed', () => {
  let tree: any;
  try {
    act(() => { tree = create(<NativeInventoryOverview />); });
    expect(mockOptions.at(-1).enabled).toBe(false);
    expect(tree.root.findAllByType('WebView')).toHaveLength(0);
    const button = (title: string) => tree.root.findAll((node: any) => node.props.title === title)[0];
    act(() => button('Show sectors & map ▾').props.onPress());
    expect(mockOptions.at(-1).enabled).toBe(true);
    act(() => button('Map').props.onPress());
    expect(tree.root.findAllByType('WebView')).toHaveLength(1);
    act(() => button('Hide sector details ▴').props.onPress());
    expect(mockOptions.at(-1).enabled).toBe(false);
    expect(tree.root.findAllByType('WebView')).toHaveLength(0);
  } finally { act(() => tree?.unmount()); }
});
