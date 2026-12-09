import { NativeProductTour } from '@/components/product-tour';
import { workspaceIcon } from '@/lib/workspace-icon';
import { AssistantMenuAction } from '@/components/assistant-menu-action';
import { NativeFormContext } from '@/lib/native-form';
import { useState } from 'react';
import { Image } from 'expo-image';
import { View, useWindowDimensions, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import { ArrowLeft, Languages, LogOut, Moon, MoreHorizontal, Sun, UserRound } from 'lucide-react-native';
import { Button, Card, IconBtn, Sheet, Txt } from '@/ui';
import { useTheme, useThemeMode } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { goBack } from '@/lib/navigation';
import { LanguageSheet } from '@/components/language';
import { NotificationBell } from '@/components/notification-bell';
import { alert } from '@/lib/i18n';
import { showError } from '@/lib/hooks';

export function BrokerScreen({
  title,
  subtitle,
  children,
  back = false,
  action,
  toolbar,
  assistantInHeader = false,
  compactHeader = false,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  back?: boolean;
  action?: React.ReactNode;
  toolbar?: React.ReactNode;
  assistantInHeader?: boolean;
  compactHeader?: boolean;
}) {
  const { c, isDark } = useTheme();
  const setMode = useThemeMode((s) => s.setMode);
  const [langSheetOpen, setLangSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { isBroker: broker, user, logout } = useAuth();
  const platformMonitor = user?.role === 'SUPER_ADMIN';
  const confirmLogout = () =>
    alert('Log out?', 'Sign out of this device?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', onPress: () => logout().catch(showError) },
    ]);
  const path = usePathname();
  const profilePath = broker ? '/broker-settings' : '/profile';
  const PageIcon = workspaceIcon(title);
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(1, fontScale) < 600;
  const showHeaderAssistant = assistantInHeader || (compact && !toolbar && ['/leads', '/kyc'].includes(path));

  const toggleTheme = () => {
    setMode(isDark ? 'light' : 'dark');
  };

  return (
    <NativeFormContext.Provider value>
      <SafeAreaView edges={back ? ['top', 'bottom'] : ['top']} style={{ flex: 1, backgroundColor: c.bg }}>
        <View
          testID="workspace-header"
          style={{
            paddingHorizontal: 12,
            paddingVertical: compactHeader ? 4 : 10,
            minHeight: compactHeader ? 56 : 68,
            marginBottom: 0,
            flexDirection: 'row',
            flexWrap: 'nowrap',
            alignItems: 'center',
            gap: 8,
            backgroundColor: c.bg,
          }}
        >
          {back && (
            <IconBtn accessibilityLabel="Back" onPress={() => goBack()} style={{ flexShrink: 0 }}>
              <ArrowLeft size={22} color={c.fg} />
            </IconBtn>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
              {!back && <Image source={require('../../assets/splash-logo.png')} style={{ width: 32, height: 32, borderRadius: 10 }} />}
              {back && !compact && <PageIcon size={22} color={c.brand} accessible={false} />}
              <Txt v="h2" style={{ flex: 1, fontSize: back ? 18 : 22, lineHeight: back ? 24 : 28 }} numberOfLines={back ? 2 : 1}>
                {title}
              </Txt>
            </View>
            {subtitle && !back && (
              <Txt v="caption" color="muted" numberOfLines={1} style={{ marginTop: 2 }}>
                {subtitle}
              </Txt>
            )}
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'flex-end',
              flexShrink: 0,
              gap: 4,
            }}
          >
            {toolbar}
            {showHeaderAssistant ? <AssistantMenuAction compact onOpen={() => setSettingsOpen(false)} /> : !compact ? <NativeProductTour /> : null}
            {!back && !toolbar && <NotificationBell />}
            {compact || back ? (
              <IconBtn accessibilityLabel="More options" onPress={() => setSettingsOpen(true)} style={{ backgroundColor: c.surface }}>
                <MoreHorizontal size={20} color={c.fg} />
              </IconBtn>
            ) : (
              <>
                <IconBtn
                  accessibilityLabel="Toggle Theme"
                  onPress={toggleTheme}
                  style={{
                    width: 48,
                    height: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 24,
                    backgroundColor: c.surface,
                    borderWidth: 1,
                    borderColor: c.line,
                  }}
                >
                  {isDark ? <Sun size={18} color={c.accent} /> : <Moon size={18} color={c.fg} />}
                </IconBtn>
                <IconBtn
                  accessibilityLabel="Select Language"
                  onPress={() => setLangSheetOpen(true)}
                  style={{
                    width: 48,
                    height: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 24,
                    backgroundColor: c.surface,
                    borderWidth: 1,
                    borderColor: c.line,
                  }}
                >
                  <Languages size={18} color={c.brand} />
                </IconBtn>
                {!platformMonitor && path !== profilePath && (
                  <IconBtn
                    accessibilityLabel="Profile & settings"
                    onPress={() => router.push(broker ? '/broker-settings' : '/(user)/profile')}
                    style={{
                      width: 44,
                      height: 44,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 12,
                      backgroundColor: c.surface2,
                      borderWidth: 1,
                      borderColor: c.line,
                    }}
                  >
                    <UserRound size={18} color={c.fg} />
                  </IconBtn>
                )}
                {platformMonitor && (
                  <IconBtn accessibilityLabel="Log out" onPress={confirmLogout} style={{ backgroundColor: c.surface }}>
                    <LogOut size={18} color={c.fg} />
                  </IconBtn>
                )}
              </>
            )}
          </View>
        </View>
        {action && (
          <View accessibilityLabel="Page actions" style={{ paddingHorizontal: 10, paddingBottom: 12, gap: 8 }}>
            {action}
          </View>
        )}
        <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Quick settings">
          <AssistantMenuAction onOpen={() => setSettingsOpen(false)} />
          <NativeProductTour menu />
          {(back || !!toolbar) && <NotificationBell />}
          {subtitle && (
            <Txt v="caption" color="muted">
              {subtitle}
            </Txt>
          )}
          {broker && (
            <Button
              title="Product features"
              variant="secondary"
              onPress={() => {
                setSettingsOpen(false);
                router.push('/product-tools');
              }}
            />
          )}
          <Button
            title={isDark ? 'Light theme' : 'Dark theme'}
            variant="secondary"
            icon={isDark ? <Sun size={20} color={c.accent} /> : <Moon size={20} color={c.fg} />}
            onPress={toggleTheme}
          />
          <Button
            title="Select Language"
            variant="secondary"
            icon={<Languages size={20} color={c.brand} />}
            onPress={() => {
              setSettingsOpen(false);
              setLangSheetOpen(true);
            }}
          />
          {!platformMonitor && path !== profilePath && (
            <Button
              title="Profile & settings"
              variant="secondary"
              icon={<UserRound size={20} color={c.fg} />}
              onPress={() => {
                setSettingsOpen(false);
                router.push(broker ? '/broker-settings' : '/(user)/profile');
              }}
            />
          )}
          {platformMonitor && <Button title="Log out" variant="secondary" icon={<LogOut size={20} color={c.fg} />} onPress={confirmLogout} />}
        </Sheet>
        <LanguageSheet open={langSheetOpen} onClose={() => setLangSheetOpen(false)} />
        {children}
      </SafeAreaView>
    </NativeFormContext.Provider>
  );
}
export function NativeCard({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  const { c } = useTheme();
  return (
    <Card onPress={onPress} style={[{ padding: 16, gap: 12, borderRadius: 22, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface }, style]}>
      {children}
    </Card>
  );
}
