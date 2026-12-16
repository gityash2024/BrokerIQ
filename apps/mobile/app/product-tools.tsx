import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, captureAccountContext, assertAccountContext, AccountScopeChangedError } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { View, Pressable, useWindowDimensions } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import { router, type Href } from 'expo-router';
import {
  ArrowUpRight,
  Blocks,
  Clock3,
  ChevronRight,
  Search,
  CalendarCheck2,
  Building2,
  ClipboardCheck,
  Files,
  FileCheck2,
  Send,
  ContactRound,
  ListFilter,
  GitBranch,
  Bell,
  MapPin,
  MessagesSquare,
  ScanLine,
  ClipboardPaste,
  ShieldCheck,
  Users,
  Timer,
  Trophy,
  Workflow,
  Plug,
  Handshake,
  Receipt,
  Share2,
  ChartNoAxesColumnIncreasing,
  Wrench,
} from 'lucide-react-native';
import {
  moduleForPath,
  canUseBrokerChat,
  brokerWorkspaceGroups,
  brokerUpcomingModules,
  catalogModules,
  workspaceLinkAccess,
  brokerCatalogDestinations,
  PRODUCT_CATALOG_FILTERS,
  type ProductCatalogFilter,
} from '@brokeriq/shared';
import { toast } from '@/lib/toast';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { useTheme } from '@/lib/theme';
import { BrokerScreen, NativeCard } from '@/launch/screen';
import { WorkspaceHero, WorkspaceTag } from '@/launch/workspace';
import { Input, Txt, Button, Row, Segmented } from '@/ui';
export default function ProductTools() {
  const { user } = useAuth(),
    { modules } = useConfig(),
    { c } = useTheme();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ProductCatalogFilter>('all');
  const query = search.trim().toLowerCase();
  const { width, fontScale } = useWindowDimensions();
  const expanded = width / Math.max(1, fontScale) >= 800;
  const role = user?.role ?? 'PUBLIC';
  const items = catalogModules(modules, role).filter((m) => `${m.name} ${m.description}`.toLowerCase().includes(query));
  const broker = ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(role);
  const access = useQuery({
    queryKey: ['plan-access', user?.id, user?.organizationId, role],
    queryFn: () => api<{ lockedModules: { key: string; minimumPlan: string }[] }>('/broker/billing/access'),
    enabled: broker && modules?.billing?.state === 'ACTIVE',
  });
  const [requesting, setRequesting] = useState<string | null>(null);
  const request = async (key: string) => {
    const owner = captureAccountContext();
    setRequesting(key);
    try {
      await api('/broker/billing/access-requests', { method: 'POST', body: { moduleKey: key }, ownerContext: owner });
      assertAccountContext(owner);
      toast.success('Request sent to your firm admin.');
    } catch (e) {
      if (!(e instanceof AccountScopeChangedError)) showError(e);
    } finally {
      try {
        assertAccountContext(owner);
        setRequesting(null);
      } catch {
        /* The current account owns its request state. */
      }
    }
  };
  const discovered = brokerWorkspaceGroups(modules, role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : role, true, true)
    .filter((group) => canUseBrokerChat(user) || group.key !== 'inbox')
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => link.nativeHref && (!search || `${group.label} ${link.label}`.toLowerCase().includes(query))),
    }))
    .filter((group) => group.links.length);
  const represented = new Set(discovered.flatMap((group) => group.links.map((link) => link.href)));
  const additional = brokerCatalogDestinations(user, modules, true).filter((link) => !represented.has(link.href) && link.label.toLowerCase().includes(query));
  const groups =
    filter === 'roadmap' ? [] : [...discovered, ...(additional.length ? [{ key: 'additional-tools', label: 'More workspace tools', links: additional }] : [])];
  const upcoming =
    filter === 'available' ? [] : brokerUpcomingModules(modules, role).filter((item) => `${item.name} ${item.description}`.toLowerCase().includes(query));
  if (broker)
    return (
      <BrokerScreen title="Product features" subtitle="Workspace modules and tools" back>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 12, paddingBottom: 32 }}>
          <Input
            accessibilityLabel="Find a module or tool"
            placeholder="Find a module or tool"
            value={search}
            onChangeText={setSearch}
            icon={<Search size={18} color={c.muted} />}
          />
          <Segmented value={filter} onChange={setFilter} options={[...PRODUCT_CATALOG_FILTERS]} />
          <View style={{ flexDirection: expanded ? 'row' : 'column', flexWrap: expanded ? 'wrap' : 'nowrap', alignItems: 'flex-start', gap: 12 }}>
            {groups.map((group) => (
              <View key={group.key} style={{ width: expanded ? '48%' : '100%', flexGrow: expanded ? 1 : undefined, gap: 6 }}>
                {!(group.links.length === 1 && group.links[0].label === group.label) && (
                  <Txt v="caption" color="muted" style={{ paddingHorizontal: 4, marginTop: 4 }}>
                    {group.label}
                  </Txt>
                )}
                <View style={{ backgroundColor: c.surface, borderRadius: 10, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
                  {group.links.map((link, index) => {
                    const Icon = menuIcon(link.nativeHref || '');
                    const key = moduleForPath(link.href, 'web');
                    const locked = !workspaceLinkAccess(user, modules, link) && access.data?.lockedModules.find((x) => x.key === key);
                    return (
                      <View key={link.href}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={link.label}
                          onPress={() => {
                            const reason = workspaceLinkAccess(user, modules, link);
                            if (reason) toast.info(reason);
                            else router.push(link.nativeHref as Href);
                          }}
                          style={({ pressed }) => ({
                            minHeight: 48,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            borderTopWidth: index ? 1 : 0,
                            borderTopColor: c.line,
                            backgroundColor: pressed ? c.surface2 : c.surface,
                          })}
                        >
                          <Icon size={19} color={c.brand} strokeWidth={1.8} />
                          <Txt v="small" style={{ flex: 1 }}>
                            {link.label}
                          </Txt>
                          <ChevronRight size={16} color={c.muted} />
                        </Pressable>
                        {locked && (
                          <View style={{ paddingHorizontal: 12, paddingBottom: 8, gap: 4 }}>
                            <Row wrap gap={5}>
                              <Txt v="caption" color="muted">
                                Required plan
                              </Txt>
                              <Txt v="caption" translate={false}>
                                {locked.minimumPlan}
                              </Txt>
                            </Row>
                            <Txt v="caption" color="muted">
                              Existing records remain available.
                            </Txt>
                            <Button
                              title={role === 'BROKER_ADMIN' ? 'View plans' : 'Request access'}
                              variant="ghost"
                              size="sm"
                              loading={requesting === key}
                              disabled={!!requesting}
                              style={{ alignSelf: 'flex-start' }}
                              onPress={() => (role === 'BROKER_ADMIN' ? router.push('/billing') : void request(key!))}
                            />
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
          {!!upcoming.length && (
            <View style={{ gap: 6 }}>
              <Txt v="caption" color="muted" style={{ paddingHorizontal: 4, marginTop: 4 }}>
                Coming soon
              </Txt>
              <View style={{ backgroundColor: c.surface, borderRadius: 10, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
                {upcoming.map((item, index) => (
                  <View
                    key={item.key}
                    accessibilityState={{ disabled: true }}
                    style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderTopWidth: index ? 1 : 0, borderTopColor: c.line }}
                  >
                    <Clock3 size={19} color={c.muted} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt v="small" color="muted">
                        {item.name}
                      </Txt>
                      <Txt v="caption" color="muted">
                        {item.description}
                      </Txt>
                      <Txt v="caption" color="muted">
                        Coming soon · Disabled
                      </Txt>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}
          {!groups.length && !upcoming.length && <Txt color="muted">No matching features.</Txt>}
        </ScrollView>
      </BrokerScreen>
    );

  const routes: Record<string, string> =
    role === 'BROKER_ADMIN'
      ? {
          consumer: '/home',
          today: '/dashboard',
          inventory: '/inventory',
          leads: '/leads',
          inbox: '/inbox',
          automation: '/automations',
          team: '/team',
          tenant_requirements: '/requirements',
          slot_booking: '/visits',
          sale_listings: '/broker-projects',
        }
      : role === 'BROKER_AGENT'
        ? {
            consumer: '/home',
            today: '/dashboard',
            leads: '/leads',
            inbox: '/inbox',
            tenant_requirements: '/requirements',
            slot_booking: '/visits',
          }
        : {
            consumer: '/home',
            tenant_requirements: '/customer-requirements',
            slot_booking: '/my-visits',
            sale_listings: '/sale-projects',
            commute: '/search',
            flatmates: '/flatmates',
            rent_agreement: '/agreements',
            move_in_services: '/services',
            fair_rent: '/fair-rent',
            rent_tracker: '/my-rent',
          };
  const visibleItems = items.filter((item) => item.state === 'COMING_SOON' || routes[item.key]);
  return (
    <BrokerScreen title="Product features" subtitle="Available tools and the complete upcoming roadmap." back>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 14, paddingBottom: 40 }}>
        <WorkspaceHero
          label="YOUR BROKERIQ WORKSPACE"
          title="Everything, in its place."
          description="Available tools open your workspace. Upcoming modules are visible, disabled and preserve your access settings."
        />
        <Input accessibilityLabel="Search product features" placeholder="Find a feature…" value={search} onChangeText={setSearch} />
        {role === 'BROKER_ADMIN' && items.some((item) => ['inventory', 'inbox'].includes(item.key) && item.state === 'ACTIVE') && (
          <NativeCard>
            <Row>
              <Blocks size={20} color={c.brand} />
              <Txt v="h3">Capture & fill</Txt>
            </Row>
            {items.some((item) => item.key === 'inventory' && item.state === 'ACTIVE') && (
              <Button title="Scanner · Register pages" onPress={() => router.push('/scanner')} />
            )}
            {items.some((item) => item.key === 'inbox' && item.state === 'ACTIVE') && (
              <Button title="Import properties from PDF" variant="secondary" onPress={() => router.push('/pdf-inventory')} />
            )}
            {items.some((item) => item.key === 'inventory' && item.state === 'ACTIVE') && (
              <Button title="Public rental draft scanner" variant="ghost" onPress={() => router.push('/listing-scanner')} />
            )}
          </NativeCard>
        )}
        {(['ACTIVE', 'COMING_SOON'] as const)
          .filter((state) => visibleItems.some((item) => item.state === state))
          .map((state) => (
            <View key={state} style={{ gap: 12 }}>
              <Txt v="h3">{state === 'ACTIVE' ? 'Available features' : 'Coming soon'}</Txt>
              {visibleItems
                .filter((item) => item.state === state)
                .map((item) => (
                  <NativeCard key={item.key} onPress={state === 'ACTIVE' && routes[item.key] ? () => router.push(routes[item.key] as Href) : undefined}>
                    <Row style={{ alignItems: 'flex-start' }}>
                      <View style={{ flex: 1, gap: 7 }}>
                        <Txt v="title">{item.name}</Txt>
                        <Txt v="caption" color="muted">
                          {item.description}
                        </Txt>
                      </View>
                      {state === 'COMING_SOON' ? <Clock3 size={18} color={c.muted} /> : routes[item.key] ? <ArrowUpRight size={18} color={c.brand} /> : null}
                    </Row>
                    {state === 'COMING_SOON' && (
                      <View accessibilityState={{ disabled: true }}>
                        <WorkspaceTag tone="muted" label="Coming soon · Disabled" />
                      </View>
                    )}
                  </NativeCard>
                ))}
            </View>
          ))}
        {visibleItems.length === 0 && <Txt color="muted">No matching features.</Txt>}
      </ScrollView>
    </BrokerScreen>
  );
}

function menuIcon(path: string) {
  if (path === '/owners') return Building2;
  if (path === '/tokens') return Receipt;
  if (path === '/analytics') return ChartNoAxesColumnIncreasing;
  if (path === '/invite-brokers') return Users;
  if (path === '/network') return Handshake;
  if (path === '/social') return Share2;
  if (path.includes('dashboard')) return CalendarCheck2;
  if (path.includes('survey')) return ClipboardCheck;
  if (path.includes('pdf-inventory')) return Files;
  if (path.includes('publication-reviews')) return FileCheck2;
  if (path.includes('inventory-listings')) return Send;
  if (path.includes('inventory')) return Building2;
  if (path.includes('requirements')) return ListFilter;
  if (path.includes('pipeline')) return GitBranch;
  if (path.includes('follow-ups')) return Bell;
  if (path.includes('maps')) return MapPin;
  if (path.includes('visits')) return CalendarCheck2;
  if (path.includes('leads')) return ContactRound;
  if (path.includes('inbox')) return MessagesSquare;
  if (path.includes('scanner')) return ScanLine;
  if (path.includes('capture')) return ClipboardPaste;
  if (path.includes('kyc')) return ShieldCheck;
  if (path.includes('time-logging')) return Timer;
  if (path.includes('leaderboard') || path.includes('performance')) return Trophy;
  if (path.includes('team')) return Users;
  if (path.includes('automations')) return Workflow;
  if (path.includes('connectors')) return Plug;
  if (path.includes('deals')) return Handshake;
  if (path.includes('invoices')) return Receipt;
  return Wrench;
}
