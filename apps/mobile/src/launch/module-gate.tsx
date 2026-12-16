import { ScrollView } from '@/components/keyboard-scroll-view';
import { NativeInventoryOverview } from './inventory-overview';
import { Redirect, usePathname, router } from 'expo-router';
import { Fragment } from 'react';
import { View } from 'react-native';
import { canUseBrokerChat, hasDelegatedAccess, delegatedModulePolicies, roleModulePolicies, moduleAllowed, defaultModulePolicies } from '@brokeriq/shared';
import { captureAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { BrokerScreen } from './screen';
import { Txt, Button } from '@/ui';
import { nativeConsumerPath as consumer, nativeGuestPath as guest, nativeModuleKey, nativePlatformMonitorAllowed, nativePublicProjectPath } from './routes';
const essential = [
  '/',
  '/login',
  '/connect-approve',
  '/onboarding',
  '/data-consent',
  '/handle-share',
  '/broker-settings',
  '/more',
  '/agent-kyc',
  '/kyc',
  '/drafts',
  '/product-tools',
  '/edit-profile',
  '/broker-onboarding',
  '/notifications',
  '/privacy',
  '/feedback',
];
export function NativeScreenLayout({ children, route }: { children: React.ReactNode; route: { name: string } }) {
  // Navigators retain their state while individual protected screen content waits for policy.
  if (route.name.startsWith('(')) return <>{children}</>;
  return <NativeModuleGate path={route.name === 'index' ? '/' : '/' + route.name}>{children}</NativeModuleGate>;
}
export function NativeModuleGate({ children, path: explicitPath }: { children: React.ReactNode; path?: string }) {
  const currentPath = usePathname();
  const path = explicitPath ?? currentPath;
  const { user } = useAuth();
  const context = captureAccountContext();
  const screenScope = `${context.scope}:${context.epoch}`;
  const broker = !!user && ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role);
  const config = useConfig();
  if (!canUseBrokerChat(user) && /^\/(inbox|chat|wa)(?:\/|$)/.test(path)) return <Redirect href="/(broker)/dashboard" />;
  if (user?.role === 'PROPERTY_OWNER') {
    if (['/', '/login', '/owner-properties', '/owner-property-edit', '/drafts'].includes(path)) return <Fragment key={screenScope}>{children}</Fragment>;
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
        <Button title="My properties" onPress={() => router.replace('/owner-properties')} />
      </View>
    );
  }
  if (user?.role === 'SUB_BROKER_ADMIN' && path === '/kyc' && user.organization?.id) return <Fragment key={screenScope}>{children}</Fragment>;
  if (path.startsWith('/photos/')) return <Fragment key={screenScope}>{children}</Fragment>;
  if (essential.includes(path) && !(user?.role === 'SUB_BROKER_ADMIN' && ['/kyc', '/drafts', '/broker-onboarding'].includes(path)))
    return <Fragment key={screenScope}>{children}</Fragment>;
  const delegated = user?.role === 'SUB_BROKER_ADMIN';
  const key =
    delegated && path === '/performance'
      ? 'team'
      : delegated && path === '/drafts'
        ? 'inventory'
        : delegated && path.startsWith('/chat/')
          ? 'inbox'
          : path === '/dashboard-records'
            ? broker
              ? 'today'
              : 'consumer'
            : nativeModuleKey(path);
  const role = user?.role ?? (nativePublicProjectPath.test(path) ? 'USER' : 'PUBLIC');
  const policies = delegated ? delegatedModulePolicies(config.modules, user?.delegatedPermissions ?? []) : roleModulePolicies(config.modules, user);
  const actionAllowed =
    (!delegated && !user?.rolePermissions) ||
    (path === '/inventory-edit'
      ? hasDelegatedAccess(user, 'inventory', 'view') && (hasDelegatedAccess(user, 'inventory', 'create') || hasDelegatedAccess(user, 'inventory', 'edit'))
      : path === '/add-lead'
        ? hasDelegatedAccess(user, 'leads', 'create')
        : path === '/scanner'
          ? hasDelegatedAccess(user, 'inventory', 'create')
          : path === '/publication-reviews'
            ? hasDelegatedAccess(user, 'inventory', 'approve')
            : path === '/publish-rental'
              ? hasDelegatedAccess(user, 'inventory', 'publish')
              : path === '/connectors'
                ? hasDelegatedAccess(user, 'automation', 'connection_status')
                : true);
  const allowed =
    actionAllowed &&
    config.loaded &&
    moduleAllowed(policies, key, delegated ? 'BROKER_ADMIN' : role) &&
    (consumer.test(path) || path === '/dashboard-records'
      ? !!user || guest.test(path)
      : nativePlatformMonitorAllowed(path, role) || (broker && !!user?.organization?.id));
  if (broker && path === '/dashboard' && !allowed)
    return (
      <BrokerScreen title="Today">
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <Txt>Open an assigned module.</Txt>
          <Button title="Product tools" onPress={() => router.push('/product-tools')} />
          <NativeInventoryOverview />
        </ScrollView>
      </BrokerScreen>
    );
  if (allowed) return <Fragment key={screenScope}>{children}</Fragment>;
  // Protected children must never mount behind an overlay: their hooks would still fetch/mutate.
  const loading = !config.loaded && !config.error;
  const login = !user && consumer.test(path) && !guest.test(path);
  const policy = config.modules?.[key] ?? defaultModulePolicies()[key];
  const upcoming = policy?.state === 'COMING_SOON';
  return (
    <BrokerScreen
      title={
        loading
          ? 'Getting things ready…'
          : login
            ? 'Sign in to continue'
            : config.error
              ? 'Connection needs attention'
              : upcoming
                ? 'Coming soon · Disabled'
                : policy?.state === 'HIDDEN'
                  ? 'Module disabled'
                  : 'Access restricted'
      }
    >
      <View style={{ padding: 16, gap: 16 }}>
        <Txt color="muted">
          {loading
            ? 'Loading your workspace permissions.'
            : login
              ? 'Save properties, send enquiries and plan visits with your customer account.'
              : config.error
                ? 'We could not load access settings. Your saved drafts remain on this device.'
                : user?.role === 'SUPER_ADMIN'
                  ? 'Open the responsive web Admin Portal to manage the platform.'
                  : upcoming
                    ? 'This workflow is on the product roadmap. Existing records remain safe while it is disabled.'
                    : 'This feature is not enabled for your account. Your records and offline drafts remain safe.'}
        </Txt>
        {config.storageError && <Txt color="danger">{config.storageError}</Txt>}
        {!loading && (
          <>
            <Button
              title={login ? 'Sign in' : 'Back to home'}
              onPress={() => router.replace(login ? '/login' : broker ? '/(broker)/dashboard' : '/(user)/home')}
            />
            <Button title="Retry" variant="secondary" onPress={() => config.refetch()} />
          </>
        )}
      </View>
    </BrokerScreen>
  );
}
