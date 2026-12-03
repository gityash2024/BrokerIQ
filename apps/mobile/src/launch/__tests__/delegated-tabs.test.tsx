import React from 'react';
import { defaultModulePolicies, delegableModules, delegatedGrant } from '@brokeriq/shared';
import { TabBar } from '@/components/tab-bar';

const { act, create } = require('react-test-renderer');
const mockPolicies = defaultModulePolicies();
let mockUser: { role: string; delegatedPermissions?: string[]; agentChatEnabled?: boolean };
jest.mock('lucide-react-native', () => ({ MoreHorizontal: require('react-native').View }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/config', () => ({ useConfig: () => ({ modules: mockPolicies }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { bg: '#fff', brand: '#44f' }, isDark: false }) }));
jest.mock('@/ui', () => ({ Txt: require('react-native').Text, Sheet: ({ open, children }: any) => open ? <>{children}</> : null, Button: ({ title }: any) => <>{title}</> }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn().mockResolvedValue(undefined), ImpactFeedbackStyle: { Light: 'Light' } }));

it('renders and navigates the granted broker tabs under the delegated role', () => {
  const routes = ['dashboard', 'inventory', 'leads', 'inbox', 'kyc', 'automations'].map((name) => ({ name, key: name }));
  const descriptors = Object.fromEntries(routes.map(({ key }) => [key, { options: { title: key } }]));
  const navigation = { emit: jest.fn().mockReturnValue({}), navigate: jest.fn() };
  const component = <TabBar state={{ routes, index: 0 }} descriptors={descriptors} navigation={navigation} />;
  let tree: ReturnType<typeof create>;
  const tabs = () => tree.root.findAll((node: any) => node.props.accessibilityRole === 'tab' && typeof node.props.onPress === 'function' && typeof node.type !== 'string');
  const labels = () => tabs().map((node: { props: { accessibilityLabel: string } }) => node.props.accessibilityLabel);
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: delegableModules(mockPolicies).flatMap(({ key, actions }) => actions.map((a) => delegatedGrant(key, a))) };
  act(() => { tree = create(component); });
  expect(labels()).toEqual(routes.map(({ name }) => name));
  act(() => { tabs()[2].props.onPress(); });
  expect(navigation.navigate).toHaveBeenCalledWith('leads');

  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: ['leads:view', 'inventory:edit'] };
  act(() => { tree.update(React.cloneElement(component)); });
  expect(labels()).toEqual(['dashboard', 'leads']);
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: [] };
  act(() => { tree.update(React.cloneElement(component)); });
  expect(labels()).toEqual(['dashboard']);
  act(() => { tree.unmount(); });
});

it('hides and restores the Inbox tab when an active agent’s permission changes', () => {
  const routes = ['dashboard', 'leads', 'inbox'].map((name) => ({ name, key: name }));
  const descriptors = Object.fromEntries(routes.map(({ key }) => [key, { options: { title: key } }]));
  const component = <TabBar state={{ routes, index: 0 }} descriptors={descriptors} navigation={{}} />;
  let tree: ReturnType<typeof create>;
  const labels = () => tree.root.findAll((node: any) =>
    node.props.accessibilityRole === 'tab' && typeof node.props.onPress === 'function' && typeof node.type !== 'string'
  ).map((node: any) => node.props.accessibilityLabel);
  mockUser = { role: 'BROKER_AGENT' };
  act(() => { tree = create(component); });
  expect(labels()).toEqual(['dashboard', 'leads', 'inbox']);

  mockUser = { ...mockUser, agentChatEnabled: false };
  act(() => { tree.update(React.cloneElement(component)); });
  expect(labels()).toEqual(['dashboard', 'leads']);

  mockUser = { ...mockUser, agentChatEnabled: true };
  act(() => { tree.update(React.cloneElement(component)); });
  expect(labels()).toEqual(['dashboard', 'leads', 'inbox']);
  act(() => { tree.unmount(); });
});

it('keeps the phone dock to five entries and preserves secondary permission-aware navigation', () => {
  const dimensions = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1.3 });
  const routes = ['dashboard', 'inventory', 'leads', 'inbox', 'kyc', 'automations'].map((name) => ({ name, key: name }));
  const descriptors = Object.fromEntries(routes.map(({ key }) => [key, { options: { title: key } }]));
  const navigation = { emit: jest.fn().mockReturnValue({}), navigate: jest.fn() };
  mockUser = { role: 'SUB_BROKER_ADMIN', delegatedPermissions: delegableModules(mockPolicies).flatMap(({ key, actions }) => actions.map((action) => delegatedGrant(key, action))) };
  let tree: ReturnType<typeof create>;
  act(() => { tree = create(<TabBar state={{ routes, index: 0 }} descriptors={descriptors} navigation={navigation} />); });
  const tabs = tree.root.findAll((node: any) => node.props.accessibilityRole === 'tab' && typeof node.props.onPress === 'function' && typeof node.type !== 'string');
  expect(tabs.map((node: any) => node.props.accessibilityLabel)).toEqual(['dashboard', 'inventory', 'leads', 'inbox']);
  const menu = tree.root.findAllByProps({ accessibilityLabel: 'Workspace menu' }).find((node: any) => typeof node.type !== 'string');
  expect(menu).toBeDefined();
  act(() => menu.props.onPress());
  expect(tree.root.findByProps({ title: 'kyc' })).toBeDefined();
  act(() => tree.root.findByProps({ title: 'automations' }).props.onPress());
  expect(navigation.emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'automations', canPreventDefault: true });
  expect(navigation.navigate).toHaveBeenCalledWith('automations');
  expect(tree.root.findAllByProps({ title: 'automations' })).toHaveLength(0);
  act(() => tree.unmount());
  dimensions.mockRestore();
});
