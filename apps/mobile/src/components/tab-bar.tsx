import { useEffect, useState } from 'react';
import { MoreHorizontal } from 'lucide-react-native';
import { View, Pressable, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import { Button, Sheet, Txt } from '@/ui';
import * as Haptics from 'expo-haptics';
import { useConfig } from '@/lib/config';
import { canUseBrokerChat, moduleAllowed, delegatedModulePolicies, roleModulePolicies } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';

const keys: Record<string, string> = {
  dashboard: 'today',
  inventory: 'inventory',
  leads: 'leads',
  inbox: 'inbox',
  automations: 'automation',
  kyc: 'kyc',
  home: 'consumer',
  search: 'consumer',
  saved: 'consumer',
  messages: 'consumer',
  profile: 'consumer',
};

export function TabBar({ state, descriptors, navigation, badges = {} }: any) {
  const { c } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const rail = width >= 600;
  const largeText = !rail && fontScale > 1.15;
  const insets = useSafeAreaInsets();
  const { modules } = useConfig();
  const { user } = useAuth();
  const activeRoute = state.routes[state.index]?.name;
  const focusedTab = activeRoute === 'inventory-ledger' || activeRoute === 'inventory-survey' ? 'inventory' : activeRoute;
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const policies = delegated ? delegatedModulePolicies(modules, user.delegatedPermissions ?? []) : roleModulePolicies(modules, user);

  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const visibleRoutes = state.routes
          .filter(
            (route: any) =>
              keys[route.name] &&
              (route.name !== 'inbox' || canUseBrokerChat(user)) &&
              (delegated
                ? route.name === 'dashboard' || moduleAllowed(policies, keys[route.name], 'BROKER_ADMIN')
                : moduleAllowed(modules, keys[route.name], user?.role ?? 'PUBLIC')),
          );
  const overflow = !rail && visibleRoutes.length > 5;
  const primaryRoutes = overflow ? visibleRoutes.slice(0, 4) : visibleRoutes;
  const secondaryRoutes = overflow ? visibleRoutes.slice(4) : [];
  useEffect(() => { if (!overflow) setWorkspaceOpen(false); }, [overflow]);
  const selectTab = (route: any) => {
    const focused = focusedTab === route.name;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
    setWorkspaceOpen(false);
  };
  return (
    <View
      style={{
        backgroundColor: 'transparent',
        width: rail ? 112 : undefined,
        paddingBottom: insets.bottom,
        paddingTop: rail ? insets.top + 8 : 0,
        paddingHorizontal: 0,
      }}
    >
      <View
        style={{
          flexDirection: rail ? 'column' : 'row',
          flexWrap: 'nowrap',
          alignItems: rail ? 'stretch' : 'center',
          justifyContent: rail ? 'flex-start' : 'space-around',
          gap: rail ? 8 : 0,
          flex: rail ? 1 : undefined,
          backgroundColor: c.surface,
          borderWidth: 0,
          borderTopWidth: rail ? 0 : 1,
          borderRightWidth: rail ? 1 : 0,
          borderColor: c.line,
          borderRadius: 0,
          paddingVertical: 0,
          paddingHorizontal: 4,
          shadowColor: '#000',
          shadowOpacity: 0,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 4 },
          elevation: 0,
        }}
      >
        {primaryRoutes
          .map((route: any) => {
            const options = descriptors[route.key].options;
            const focused = focusedTab === route.name;
            const activeColor = c.fg;
            const inactiveColor = c.muted;

            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.title}
                onPress={() => selectTab(route)}
                style={{
                  flexGrow: rail ? 0 : 1,
                  flexBasis: rail ? undefined : 0,
                  minHeight: rail ? 68 : largeText ? 64 : 56,
                  minWidth: 0,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: 4,
                  paddingHorizontal: 0,
                  gap: 2,
                }}
              >
                {/* Active Capsule Dock */}
                <View
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 3,
                    borderRadius: 12,
                    backgroundColor: focused ? c.brandSoft : 'transparent',
                    borderWidth: 1,
                    borderColor: 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {options.tabBarIcon?.({
                    focused,
                    color: focused ? c.brand : inactiveColor,
                    size: 20,
                  })}

                  {/* Badge Notification */}
                  {badges[route.name] > 0 && (
                    <View
                      style={{
                        position: 'absolute',
                        right: 2,
                        top: 2,
                        minWidth: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: c.danger,
                        borderWidth: 1,
                        borderColor: c.nav,
                      }}
                    />
                  )}
                </View>

                {/* Tab Label */}
                <Txt
                  v="caption"
                  style={{
                    fontSize: 10.5,
                    lineHeight: 14,
                    textAlign: 'center',
                    alignSelf: 'stretch',
                    paddingHorizontal: 1,
                    color: focused ? activeColor : inactiveColor,
                    fontWeight: '500',
                    letterSpacing: 0,
                  }}
                  numberOfLines={2}
                >
                  {options.title}
                </Txt>
              </Pressable>
            );
          })}
        {overflow && <Pressable accessibilityRole="button" accessibilityLabel="Workspace menu" accessibilityState={{ expanded: workspaceOpen, selected: secondaryRoutes.some((route: any) => route.name === focusedTab) }} onPress={() => setWorkspaceOpen(true)} style={{ flex: 1, minHeight: largeText ? 64 : 56, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <MoreHorizontal size={21} color={secondaryRoutes.some((route: any) => route.name === focusedTab) ? c.brand : c.muted} />
          <Txt v="caption" numberOfLines={2} style={{ fontSize: 10.5, lineHeight: 14, textAlign: 'center' }}>More</Txt>
        </Pressable>}
      </View>
      <Sheet open={workspaceOpen} onClose={() => setWorkspaceOpen(false)} title="Workspace">
        {secondaryRoutes.map((route: any) => <Button key={route.key} title={descriptors[route.key].options.title} variant="secondary" onPress={() => selectTab(route)} />)}
      </Sheet>
    </View>
  );
}
