import { NativeConnectProfile } from '@/launch/connect-profile';
import { Alert, Linking, View } from 'react-native';
import { router } from 'expo-router';
import { tr } from '@/lib/i18n';
import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BadgeCheck,
  FileSignature,
  Truck,
  Users,
  Bell,
  Briefcase,
  Building2,
  Calculator,
  CalendarCheck,
  ChevronRight,
  ClipboardList,
  HelpCircle,
  Languages,
  LogIn,
  LogOut,
  MessageSquareHeart,
  Moon,
  PlusCircle,
  Send,
  ShieldCheck,
  Sun,
  SunMoon,
  UserCog,
  IndianRupee,
  Gift,
} from 'lucide-react-native';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useLightStatusBar } from '@/lib/hooks';
import { useTheme, useThemeMode } from '@/lib/theme';
import { Avatar, Badge, Card, PressableScale, Row, Txt, useStatusScrim } from '@/ui';
import { LanguageSwitch } from '@/components/language';
import { moduleAllowed, isStaff } from '@brokeriq/shared';

function Item({
  icon,
  label,
  sub,
  onPress,
  tint,
  right,
}: {
  icon: React.ReactNode;
  label: string;
  sub?: string;
  onPress?: () => void;
  tint?: string;
  right?: React.ReactNode;
}) {
  const { c } = useTheme();
  return (
    <PressableScale
      accessibilityLabel={label}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 }}
    >
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: `${tint ?? c.brand}1c`, alignItems: 'center', justifyContent: 'center' }}>
        {icon}
      </View>
      <View style={{ flex: 1 }}>
        <Txt v="bodyStrong">{label}</Txt>
        {!!sub && (
          <Txt v="caption" color="muted">
            {sub}
          </Txt>
        )}
      </View>
      {right ?? <ChevronRight size={18} color={c.subtle} />}
    </PressableScale>
  );
}

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 18 }}>
      {!!title && (
        <Txt v="label" color="subtle" style={{ marginLeft: 6, marginBottom: 8 }}>
          {title}
        </Txt>
      )}
      <Card style={{ paddingVertical: 4 }}>{children}</Card>
    </View>
  );
}

export default function Profile() {
  const config = useConfig();
  useLightStatusBar();
  const scrim = useStatusScrim();
  const { c } = useTheme();
  const { user, logout, isBroker } = useAuth();
  const { app, flags } = useConfig();
  const mode = useThemeMode((s) => s.mode);
  const setMode = useThemeMode((s) => s.setMode);
  const nextMode = mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system';
  const handleLogout = () => {
    Alert.alert(tr('Log out of BrokerIQ?'), tr('Are you sure you want to log out of your account?'), [
      { text: tr('Cancel'), style: 'cancel' },
      { text: tr('Log out'), style: 'destructive', onPress: logout },
    ]);
  };
  const quickActions = [
    { label: 'Post property', icon: PlusCircle, path: '/post-property' },
    { label: 'My listings', icon: Building2, path: '/my-listings' },
    ...(moduleAllowed(config.modules, 'slot_booking', user?.role ?? 'USER') ? [{ label: 'My visits', icon: CalendarCheck, path: '/my-visits' }] : []),
    { label: 'Enquiries', icon: Send, path: '/enquiries' },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Animated.ScrollView
        onScroll={scrim.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: 130 }}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient colors={['#1e1b4b', '#1e1b4b']} style={{ borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }}>
          <SafeAreaView edges={['top']} style={{ padding: 16, paddingBottom: 30 }}>
            {user ? (
              <Row gap={14}>
                <Avatar name={user.name} uri={user.avatarUrl} size={64} />
                <View style={{ flex: 1 }}>
                  <Txt v="h2" color="white">
                    {user.name}
                  </Txt>
                  <Txt v="small" color="rgba(255,255,255,0.75)">
                    {user.email}
                  </Txt>
                  {user.emailVerified && <Badge label="Verified email" color="#6EE7B7" icon={<ShieldCheck size={11} color="#6EE7B7" />} />}
                </View>
              </Row>
            ) : (
              <View style={{ gap: 12 }}>
                <Txt v="h1" color="white">
                  {app.siteName} में आपका स्वागत है
                </Txt>
                <Txt color="rgba(255,255,255,0.8)">Login करके properties save करें, brokers से chat करें और अपनी property free post करें।</Txt>
                <PressableScale
                  onPress={() => router.push('/login')}
                  style={{
                    alignSelf: 'flex-start',
                    backgroundColor: '#F59E0B',
                    paddingHorizontal: 18,
                    paddingVertical: 12,
                    borderRadius: 14,
                    flexDirection: 'row',
                    gap: 8,
                    alignItems: 'center',
                  }}
                >
                  <LogIn size={18} color="#111" />
                  <Txt v="bodyStrong" color="#111">
                    Login / Sign up
                  </Txt>
                </PressableScale>
              </View>
            )}
          </SafeAreaView>
        </LinearGradient>
        <Animated.View entering={FadeInDown.duration(400)} style={{ paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
            {quickActions.map((action) => (
              <PressableScale
                key={action.path}
                accessibilityLabel={action.label}
                onPress={() => router.push((user ? action.path : '/login') as any)}
                style={{
                  width: '48%',
                  minHeight: 74,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  borderRadius: 14,
                  backgroundColor: c.surface,
                  borderWidth: 1,
                  borderColor: c.line,
                }}
              >
                <action.icon size={21} color={c.brand} />
                <Txt v="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                  {action.label}
                </Txt>
              </PressableScale>
            ))}
          </View>
          {isBroker && (
            <Card
              onPress={() => router.replace('/(broker)/dashboard')}
              style={{ marginTop: 18, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: c.brandSoft, borderColor: c.brand }}
            >
              <Briefcase size={24} color={c.brand} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyStrong" color="brand">
                  Broker mode पर जाएँ
                </Txt>
                <Txt v="caption" color="muted">
                  Leads, WhatsApp inbox, follow-ups
                </Txt>
              </View>
              <ChevronRight size={18} color={c.brand} />
            </Card>
          )}
          <Group title="Workspace">
            <Item
              icon={<ClipboardList size={20} color={c.brand} />}
              label="Product features & upcoming"
              sub="All tools and disabled upcoming modules"
              onPress={() => router.push('/product-tools' as any)}
            />
          </Group>
          <Group title="Property">
            {user && (
              <Item
                icon={<Building2 size={20} color={c.brand} />}
                label="My overview"
                sub="Activity, saved homes and visits"
                onPress={() => router.push('/customer-overview')}
              />
            )}
            <Item
              icon={<PlusCircle size={20} color={c.accent} />}
              tint={c.accent}
              label="Property post करें (FREE)"
              sub="Owners के लिए — सीधे buyers/tenants से leads"
              onPress={() => router.push(user ? '/post-property' : '/login')}
            />
            <Item icon={<Building2 size={20} color={c.brand} />} label="मेरी listings" onPress={() => router.push(user ? '/my-listings' : '/login')} />
            {moduleAllowed(config.modules, 'tenant_requirements', user?.role ?? 'USER') && (
              <Item
                icon={<ClipboardList size={20} color={c.brand} />}
                label="मेरी ज़रूरतें"
                sub="मिलती property आते ही alert"
                onPress={() => router.push(user ? '/customer-requirements' : '/login')}
              />
            )}
            {moduleAllowed(config.modules, 'slot_booking', user?.role ?? 'USER') && (
              <Item
                icon={<CalendarCheck size={20} color={c.info} />}
                tint={c.info}
                label="My site visits"
                onPress={() => router.push(user ? '/my-visits' : '/login')}
              />
            )}
            {config.flags.sale_listings && moduleAllowed(config.modules, 'sale_listings', 'USER') && (
              <>
                <Item icon={<Building2 size={20} color={c.brand} />} label="New Projects" onPress={() => router.push('/sale-projects')} />
                {!!user && (
                  <Item icon={<CalendarCheck size={20} color={c.info} />} label="Project reservations" onPress={() => router.push('/project-reservations')} />
                )}
              </>
            )}
            {moduleAllowed(config.modules, 'rent_tracker', user?.role ?? 'USER') && (
              <Item
                icon={<IndianRupee size={20} color={c.success} />}
                tint={c.success}
                label="मेरा किराया"
                sub="UPI से pay करें, rent receipts"
                onPress={() => router.push(user ? '/my-rent' : '/login')}
              />
            )}
            {user && moduleAllowed(config.modules, 'referrals', user?.role ?? 'USER') && (
              <Item
                icon={<Gift size={20} color={c.accent} />}
                tint={c.accent}
                label="दोस्तों को बुलाएँ"
                sub="Invite link share करें"
                onPress={() => router.push('/invite')}
              />
            )}
            {moduleAllowed(config.modules, 'flatmates', user?.role ?? 'USER') && (
              <Item
                icon={<Users size={20} color={c.brand} />}
                label="Flatmates"
                sub="साथ रहने के लिए flatmate / room"
                onPress={() => router.push(user ? '/flatmates' : '/login')}
              />
            )}
            {moduleAllowed(config.modules, 'rent_agreement', user?.role ?? 'USER') && (
              <Item
                icon={<FileSignature size={20} color={c.accent} />}
                tint={c.accent}
                label="Rent agreement (PDF)"
                onPress={() => router.push(user ? '/agreements' : '/login')}
              />
            )}
            {moduleAllowed(config.modules, 'rent_tracker', user?.role ?? 'USER') && (
              <Item icon={<Calculator size={20} color={c.brand} />} label="My rent" onPress={() => router.push(user ? '/my-rent' : '/login')} />
            )}
            {moduleAllowed(config.modules, 'move_in_services', user?.role ?? 'USER') && (
              <Item icon={<Truck size={20} color={c.success} />} tint={c.success} label="Move-in services" onPress={() => router.push('/services')} />
            )}
            {moduleAllowed(config.modules, 'fair_rent', user?.role ?? 'USER') && (
              <Item icon={<Calculator size={20} color={c.brand} />} label="Fair rent checker" onPress={() => router.push('/fair-rent')} />
            )}
            {isStaff(user?.role) && (
              <Item
                icon={<ShieldCheck size={20} color={c.danger} />}
                tint={c.danger}
                label="Admin (BrokerIQ team)"
                sub="Listings review, reports, block/unblock, field verification"
                onPress={() => router.push('/admin')}
              />
            )}

            <Item icon={<Send size={20} color={c.info} />} tint={c.info} label="मेरी enquiries" onPress={() => router.push(user ? '/enquiries' : '/login')} />
          </Group>
          <Group title="Account">
            {user && <Item icon={<Bell size={20} color={c.brand} />} label="Notifications" onPress={() => router.push('/notifications')} />}
            {user && <Item icon={<UserCog size={20} color={c.brand} />} label="Profile & password" onPress={() => router.push('/edit-profile')} />}
            {user && (
              <Item
                icon={<ShieldCheck size={20} color={c.success} />}
                tint={c.success}
                label="Privacy & data sharing"
                sub="Location / contacts — आपकी मर्ज़ी"
                onPress={() => router.push('/privacy')}
              />
            )}
            <LanguageSwitch
              render={(label, open) => <Item icon={<Languages size={20} color={c.brand} />} label="भाषा / Language" sub={label} onPress={open} />}
            />
            <Item
              icon={
                mode === 'dark' ? (
                  <Moon size={20} color={c.brand} />
                ) : mode === 'light' ? (
                  <Sun size={20} color={c.brand} />
                ) : (
                  <SunMoon size={20} color={c.brand} />
                )
              }
              label="Theme"
              sub={mode === 'system' ? 'System' : mode === 'dark' ? 'Dark' : 'Light'}
              onPress={() => setMode(nextMode)}
            />
            {user && !isBroker && app.auth?.allowBrokerSignup !== false && (
              <Item
                icon={<Briefcase size={20} color={c.accent} />}
                tint={c.accent}
                label="Broker हैं? Free CRM शुरू करें"
                sub="सारी portal leads एक app में"
                onPress={() => router.push('/broker-onboarding')}
              />
            )}
          </Group>
          <Group title="Help">
            <Item
              icon={<MessageSquareHeart size={20} color="#E11D48" />}
              tint="#E11D48"
              label="Feedback & new features"
              sub="सुझाव दें, roadmap पर vote करें"
              onPress={() => router.push('/feedback')}
            />
            {!!(app.supportWhatsApp || app.supportPhone) && (
              <Item
                icon={<HelpCircle size={20} color={c.info} />}
                tint={c.info}
                label="Support से बात करें"
                onPress={() => Linking.openURL(app.supportWhatsApp ? `https://wa.me/${app.supportWhatsApp.replace(/\D/g, '')}` : `tel:${app.supportPhone}`)}
              />
            )}
            {user && <NativeConnectProfile />}
            {user && <Item icon={<LogOut size={20} color={c.danger} />} tint={c.danger} label="Logout" onPress={handleLogout} right={<View />} />}
          </Group>
          <Txt v="caption" color="subtle" style={{ textAlign: 'center', marginTop: 20 }}>
            {app.siteName} v{Constants.expoConfig?.version}
          </Txt>
        </Animated.View>
      </Animated.ScrollView>
      {scrim.view}
    </View>
  );
}
