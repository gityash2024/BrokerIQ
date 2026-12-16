'use client';
import { WorkspaceProductTour } from './product-tour';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { ConnectProfile } from './connect-profile';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { motion } from 'motion/react';
import * as DM from '@radix-ui/react-dropdown-menu';
import {
  Bell,
  LogOut,
  Menu,
  Building2,
  SlidersHorizontal,
  Compass,
  ChevronRight,
  Settings,
  Search,
  Clock3,
  UsersRound,
  ClipboardList,
  ShieldCheck,
  FileText,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from 'lucide-react';
import { timeAgo, type NotificationsResponse } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isGateOpen, useConfig } from '@/lib/config';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';
import { Avatar, Badge, Logo } from '../ui/misc';
import { Dialog, Sheet } from '../ui/dialog';
import { Button } from '../ui/button';
import { ThemeToggle } from '../ui/theme-toggle';
import { LanguagePicker } from '../i18n/language-picker';
import { ModuleAccess } from './module-access';
import { ProductCatalog } from './product-catalog';
import { delegatedModulePolicies, brokerUpcomingModules, catalogModules, moduleAllowed, moduleForPath } from '@brokeriq/shared';

export interface NavItem {
  href: string;
  accessReason?: string;
  label: string;
  icon?: LucideIcon | React.ComponentType<{ className?: string }>;
  iconGradient?: string;
  iconShadow?: string;
  iconImage?: string;
  badge?: number | string | null;
  exact?: boolean;
  activeQuery?: { key: string; value: string; defaultValue: string };
  /** Hidden while Super Admin has this feature flag switched off ('paid' = hidden in free mode). */
  flag?: string;
  /** Only these roles see the item (Super Admin always does). */
  roles?: string[];
  /** Sub-navigation items for collapsible dropdown */
  children?: NavItem[];
}
export interface NavGroup {
  title?: string;
  items: NavItem[];
}

function isActive(pathname: string, item: NavItem, search: URLSearchParams) {
  const path = item.href.split('?')[0];
  if (item.activeQuery) {
    const { key, value, defaultValue } = item.activeQuery;
    if (pathname.startsWith(path + '/')) return pathname.split('/')[3] === value;
    return pathname === path && (search.get(key) ?? defaultValue) === value;
  }
  return item.exact ? pathname === path : pathname === path || pathname.startsWith(path + '/');
}

function NavIcon({ item, active }: { item: NavItem; active: boolean }) {
  if (item.iconImage) {
    return (
      <div
        className={cn(
          'relative size-6 shrink-0 flex items-center justify-center rounded-lg overflow-hidden transition-all duration-200 group-hover:scale-110 shadow-sm border border-black/5 dark:border-white/10',
          active ? 'ring-2 ring-brand-500/30 shadow-[0_2px_10px_rgba(37,99,235,0.25)]' : 'opacity-90 group-hover:opacity-100',
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.iconImage}
          alt=""
          className={cn('size-full object-cover select-none transition-transform duration-200', active ? 'scale-105' : 'group-hover:scale-105')}
        />
      </div>
    );
  }
  if (item.icon) {
    return <item.icon aria-hidden="true" className={cn('panel-nav-icon relative size-[21px] shrink-0 stroke-[1.9]', active && 'is-active')} />;
  }
  return <Building2 aria-hidden="true" className="panel-nav-icon relative size-[21px] shrink-0 stroke-[1.9]" />;
}

function NavEntry({
  item,
  pathname,
  query,
  onNavigate,
  config,
  role,
  searching,
  discovery,
  railCollapsed,
  onExpand,
}: {
  item: NavItem;
  pathname: string;
  query: URLSearchParams;
  onNavigate?: () => void;
  config: any;
  role?: string;
  searching?: boolean;
  discovery?: boolean;
  railCollapsed?: boolean;
  onExpand?: () => void;
}) {
  const allowedChildren = (item.children ?? []).filter(
    (child) =>
      isGateOpen(config, child.flag) &&
      (discovery ||
        ((!moduleForPath(child.href) || moduleAllowed(config.modules, moduleForPath(child.href)!, role ?? '')) &&
          (!child.roles || role === 'SUPER_ADMIN' || (!!role && child.roles.includes(role))))),
  );

  const hasChildren = allowedChildren.length > 0;
  const hasActiveChild = allowedChildren.some((child) => isActive(pathname, child, query));
  const isSelfActive = isActive(pathname, item, query) && (!item.children?.some((child) => child.activeQuery) || pathname !== item.href.split('?')[0]);
  const isItemActive = isSelfActive || hasActiveChild;

  // Automatically open/expand if current pathname matches any child's href
  const [isOpen, setIsOpen] = useState(hasActiveChild);

  useEffect(() => {
    if (hasActiveChild) {
      setIsOpen(true);
    }
  }, [hasActiveChild, pathname]);

  if (!hasChildren) {
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-disabled={!!item.accessReason || undefined}
        title={item.accessReason ?? item.label}
        aria-label={item.label}
        onClick={(event) => {
          if (item.accessReason) {
            event.preventDefault();
            toast.info(item.accessReason);
          } else onNavigate?.();
        }}
        aria-current={isSelfActive ? 'page' : undefined}
        data-active={isSelfActive || undefined}
        className={cn(
          'panel-nav-entry group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
          isSelfActive ? 'text-brand-700 dark:text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        {isSelfActive && (
          <motion.span
            layoutId="panel-nav"
            className="absolute inset-0 rounded-xl bg-brand-50 dark:bg-brand-500/15"
            transition={{ type: 'spring', stiffness: 500, damping: 40 }}
          />
        )}
        <NavIcon item={item} active={isSelfActive} />
        <span className="panel-nav-label relative flex-1">{item.label}</span>
        {item.badge ? (
          <span className="panel-nav-badge relative rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-semibold text-white">{item.badge}</span>
        ) : null}
      </Link>
    );
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        aria-label={item.label}
        title={item.label}
        data-active={isItemActive || undefined}
        onClick={() => {
          if (railCollapsed && window.matchMedia('(min-width: 1024px)').matches) {
            onExpand?.();
            setIsOpen(true);
          } else setIsOpen((prev) => !prev);
        }}
        aria-expanded={!!(isOpen || searching)}
        className={cn(
          'panel-nav-entry group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition text-left select-none',
          isItemActive ? 'text-brand-700 dark:text-white' : 'text-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        {isItemActive && !hasActiveChild && (
          <motion.span
            layoutId="panel-nav"
            className="absolute inset-0 rounded-xl bg-brand-50 dark:bg-brand-500/15"
            transition={{ type: 'spring', stiffness: 500, damping: 40 }}
          />
        )}
        <NavIcon item={item} active={isItemActive} />
        <span className="panel-nav-label relative flex-1">{item.label}</span>
        {item.badge ? (
          <span className="panel-nav-badge relative rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-semibold text-white">{item.badge}</span>
        ) : null}
        <ChevronRight
          className={cn(
            'panel-nav-chevron relative size-4 shrink-0 text-subtle transition-transform duration-200 group-hover:text-fg',
            (isOpen || searching) && 'rotate-90 text-fg',
          )}
        />
      </button>

      {(isOpen || searching) && (
        <div className="panel-nav-children ml-3 space-y-0.5 pl-4">
          {allowedChildren.map((child) => {
            const childActive = isActive(pathname, child, query);
            const ChildIcon = child.icon;
            return (
              <Link
                key={child.href}
                href={child.href}
                aria-disabled={!!child.accessReason || undefined}
                title={child.accessReason}
                onClick={(event) => {
                  if (child.accessReason) {
                    event.preventDefault();
                    toast.info(child.accessReason);
                  } else onNavigate?.();
                }}
                aria-current={childActive ? 'page' : undefined}
                className={cn(
                  'group relative flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-semibold transition',
                  childActive
                    ? 'bg-brand-50 text-brand-700 font-semibold dark:bg-brand-500/15 dark:text-brand-300'
                    : 'text-muted hover:bg-surface-2 hover:text-fg',
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {ChildIcon && (
                    <ChildIcon
                      className={cn(
                        'size-3.5 shrink-0 transition-colors',
                        childActive ? 'text-brand-600 dark:text-brand-400' : 'text-subtle group-hover:text-fg',
                      )}
                    />
                  )}
                  <span className="truncate">{child.label}</span>
                </div>
                {child.badge ? <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">{child.badge}</span> : null}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Nav({ groups, onNavigate, railCollapsed, onExpand }: { groups: NavGroup[]; onNavigate?: () => void; railCollapsed?: boolean; onExpand?: () => void }) {
  const pathname = usePathname();
  const query = useSearchParams();
  const baseConfig = useConfig();
  const actor = useAuth().user;
  const delegated = actor?.role === 'SUB_BROKER_ADMIN';
  const config = delegated ? { ...baseConfig, modules: delegatedModulePolicies(baseConfig.modules, actor.delegatedPermissions ?? []) } : baseConfig;
  const role = delegated ? 'BROKER_ADMIN' : actor?.role;
  const [search, setSearch] = useState('');
  const term = search.trim().toLocaleLowerCase();
  const discovery = ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(actor?.role ?? '');
  const canShow = (item: NavItem) =>
    isGateOpen(config, item.flag) &&
    (discovery ||
      ((!moduleForPath(item.href) || moduleAllowed(config.modules, moduleForPath(item.href)!, role ?? '')) &&
        (!item.roles || role === 'SUPER_ADMIN' || (!!role && item.roles.includes(role)))));
  const visible = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(canShow).flatMap((item) => {
        const children = item.children?.filter(canShow);
        if (!term || item.label.toLocaleLowerCase().includes(term)) return [{ ...item, children }];
        const matches = children?.filter((child) => child.label.toLocaleLowerCase().includes(term));
        return matches?.length ? [{ ...item, children: matches }] : [];
      }),
    }))
    .filter((group) => group.items.length);
  const roadmap =
    role === 'SUPER_ADMIN'
      ? catalogModules(config.modules, role).filter((item) => item.state === 'COMING_SOON')
      : brokerUpcomingModules(config.modules, role ?? '');
  const upcoming = roadmap.filter((item) => `${item.name} ${item.description}`.toLocaleLowerCase().includes(term));
  return (
    <nav aria-label="Workspace navigation" className="space-y-4">
      <div className="panel-nav-search relative">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-subtle" />
        <input
          aria-label="Find a module or tool"
          placeholder="Find a module or tool"
          value={search}
          onFocus={() => {
            if (railCollapsed && window.matchMedia('(min-width: 1024px)').matches) onExpand?.();
          }}
          onChange={(e) => setSearch(e.target.value)}
          className="h-10 w-full rounded-xl border border-line bg-surface-2 pl-9 pr-3 text-xs outline-none focus:border-brand-500"
        />
      </div>
      {visible.map((group, index) => (
        <div key={group.title ?? index}>
          {group.title && <p className="panel-nav-heading mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-subtle">{group.title}</p>}
          <div className="space-y-0.5">
            {group.items.map((item) => (
              <NavEntry
                key={item.href}
                item={item}
                pathname={pathname}
                query={query}
                onNavigate={onNavigate}
                config={config}
                role={role}
                searching={!!term}
                discovery={discovery}
                railCollapsed={railCollapsed}
                onExpand={onExpand}
              />
            ))}
          </div>
        </div>
      ))}
      {!!upcoming.length && (
        <details className="panel-roadmap rounded-xl border border-dashed border-line" open={term ? true : undefined}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-xs font-semibold text-muted">
            <Clock3 className="size-4" />
            <span>Coming soon</span>
            <span className="ml-auto text-subtle">{upcoming.length}</span>
          </summary>
          <div className="space-y-2 border-t border-line px-3 py-3">
            {upcoming.map((item) => (
              <div key={item.key} aria-disabled="true" className="rounded-lg bg-surface-2 p-2.5">
                <p className="text-xs font-semibold text-muted">{item.name}</p>
                <p className="mt-1 text-[11px] leading-4 text-subtle">{item.description}</p>
                <span className="mt-1 block text-[10px] font-semibold text-subtle">Coming soon · Disabled</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {!visible.length && !upcoming.length && <p className="px-3 text-xs text-muted">No matching features.</p>}
    </nav>
  );
}

function MobileWorkspaceShortcuts({ groups, onNavigate }: { groups: NavGroup[]; onNavigate: () => void }) {
  const pathname = usePathname();
  const query = useSearchParams();
  const baseConfig = useConfig();
  const actor = useAuth().user;
  const delegated = actor?.role === 'SUB_BROKER_ADMIN';
  const config = delegated ? { ...baseConfig, modules: delegatedModulePolicies(baseConfig.modules, actor.delegatedPermissions ?? []) } : baseConfig;
  const role = delegated ? 'BROKER_ADMIN' : actor?.role;
  const discovery = ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(actor?.role ?? '');
  const shortcuts = groups
    .flatMap((group) => group.items)
    .filter((item) => {
      if (item.accessReason || !isGateOpen(config, item.flag)) return false;
      if (discovery) return true;
      const targetModule = moduleForPath(item.href);
      return (
        (!targetModule || moduleAllowed(config.modules, targetModule, role ?? '')) &&
        (!item.roles || role === 'SUPER_ADMIN' || (!!role && item.roles.includes(role)))
      );
    });

  if (!shortcuts.length) return null;
  return (
    <nav aria-label="Workspace shortcuts" className="workspace-mobile-shortcuts border-b border-line bg-surface lg:hidden">
      <div className="scrollbar-none flex gap-2 overflow-x-auto px-3 py-2 sm:px-6">
        {shortcuts.map((item) => {
          const active = isActive(pathname, item, query) || item.children?.some((child) => isActive(pathname, child, query));
          return (
            <Link
              key={item.href + item.label}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              aria-label={item.label}
              className={cn(
                'flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
                active
                  ? 'border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-500/15 dark:text-brand-300'
                  : 'border-line bg-surface-2 text-muted hover:border-brand-200 hover:text-fg',
              )}
            >
              <NavIcon item={item} active={!!active} />
              <span>{item.label}</span>
              {item.badge ? <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] text-white">{item.badge}</span> : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function NotificationsBell({ href }: { href: string }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const { data, refetch, isError, isLoading } = useQuery({
    queryKey: ['notifications', user?.id, 'summary'],
    enabled: !!user,
    queryFn: () => api<NotificationsResponse>('/me/notifications'),
    refetchInterval: 60_000,
  });
  useRealtime('notification', () => refetch());
  const unread = data?.unreadCount ?? 0;
  const markAll = async () => {
    try {
      await api('/me/notifications/read', { method: 'POST', body: {} });
      await client.invalidateQueries({ queryKey: ['notifications'] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <DM.Root>
      <DM.Trigger
        className="panel-topbar-control relative grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-fg"
        aria-label="Notifications"
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-[360px] max-w-[92vw] overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-semibold">Notifications</p>
            {unread > 0 && (
              <button onClick={markAll} className="text-xs font-semibold text-brand-600">
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {(data?.items ?? []).slice(0, 15).map((n: any) => (
              <DM.Item key={n.id} asChild>
                <Link
                  href={'/notification?notification=' + encodeURIComponent(n.id)}
                  className={cn('flex gap-3 border-b border-line px-4 py-3 outline-none hover:bg-surface-2', !n.readAt && 'bg-brand-50/50 dark:bg-brand-500/5')}
                >
                  {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600" />}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{n.title}</p>
                    {n.body && <p className="line-clamp-2 text-xs text-muted">{n.body}</p>}
                    <p className="mt-0.5 text-[11px] text-subtle">{timeAgo(n.createdAt)}</p>
                  </div>
                </Link>
              </DM.Item>
            ))}
            {isError && (
              <button className="p-4 text-sm" onClick={() => refetch()}>
                Notifications नहीं मिलीं · Retry
              </button>
            )}
            {isLoading && <LoadingArtwork className="h-16" label="Loading…" />}
            {!isError && !isLoading && !data?.items?.length && <p className="p-6 text-center text-sm text-muted">कोई notification नहीं</p>}
          </div>
          <Link href={href} className="block px-4 py-3 text-center text-sm font-semibold text-brand-600 hover:bg-surface-2">
            सब देखें
          </Link>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

export function PanelShell({
  groups,
  children,
  title,
  accent = 'brand',
  headerExtra,
  notificationsHref,
  footer,
}: {
  groups: NavGroup[];
  children: React.ReactNode;
  title: string;
  accent?: 'brand' | 'dark';
  headerExtra?: React.ReactNode;
  notificationsHref: string;
  footer?: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { app } = useConfig();
  const [open, setOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const accountHref = user?.role === 'SUPER_ADMIN' ? '/admin/settings/app' : user?.role === 'USER' ? '/user/account/profile' : '/broker/settings';
  const sidebarPreference = `biq.sidebar.${user?.id ?? 'guest'}.${user?.organization?.id ?? 'platform'}.${title}`;
  const pathname = usePathname();
  useEffect(() => {
    try {
      setRailCollapsed(localStorage.getItem(sidebarPreference) === 'collapsed');
    } catch {
      setRailCollapsed(false);
    }
  }, [sidebarPreference]);
  const toggleSidebar = () =>
    setRailCollapsed((previous) => {
      const next = !previous;
      try {
        localStorage.setItem(sidebarPreference, next ? 'collapsed' : 'expanded');
      } catch {}
      return next;
    });
  const expandSidebar = useCallback(() => {
    setRailCollapsed(false);
    try {
      localStorage.setItem(sidebarPreference, 'expanded');
    } catch {}
  }, [sidebarPreference]);
  const focusWorkspaceSearch = useCallback(() => {
    expandSidebar();
    if (window.innerWidth < 1024 && !document.querySelector('.panel-topbar-search input')) setOpen(true);
    window.setTimeout(() => {
      const selector =
        window.innerWidth < 1024 ? '.panel-drawer input[aria-label="Find a module or tool"]' : '.panel-sidebar input[aria-label="Find a module or tool"]';
      (document.querySelector<HTMLInputElement>('.panel-topbar-search input') ?? document.querySelector<HTMLInputElement>(selector))?.focus();
    }, 80);
  }, [expandSidebar]);
  useEffect(() => {
    const searchKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        focusWorkspaceSearch();
      }
    };
    window.addEventListener('keydown', searchKey);
    return () => window.removeEventListener('keydown', searchKey);
  }, [focusWorkspaceSearch]);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  const sidebar = (
    <div className="panel-sidebar-body flex h-full flex-col">
      <div className="panel-brand flex h-16 items-center gap-2 px-4">
        <Link aria-label="BrokerIQ home" href={user?.role === 'SUPER_ADMIN' ? '/admin' : user?.role === 'USER' ? '/user/account' : '/broker'}>
          <Logo light name={app.siteName} className="text-xl font-bold" />
        </Link>
        <Badge tone={accent === 'dark' ? 'danger' : 'brand'} className="ml-auto text-[10px]">
          {title}
        </Badge>
      </div>
      <div className="panel-nav-scroll flex-1 overflow-y-auto px-3 py-4">
        <Suspense>
          <Nav groups={groups} onNavigate={() => setOpen(false)} railCollapsed={railCollapsed} onExpand={expandSidebar} />
        </Suspense>
      </div>
      {footer}
      <div className="panel-settings border-t border-line px-3 pt-2">
        <Link
          href={accountHref}
          aria-label={user?.role === 'BROKER_AGENT' ? 'My account' : 'Settings'}
          title={user?.role === 'BROKER_AGENT' ? 'My account' : 'Settings'}
          onClick={() => setOpen(false)}
          className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Settings className="size-[18px]" />
          <span>{user?.role === 'BROKER_AGENT' ? 'My account' : 'Settings'}</span>
        </Link>
        {user?.role === 'USER' && <ProductCatalog />}
        {user && ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(user.role) && (
          <Link
            href="/broker/upcoming"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-surface-2 hover:text-fg"
          >
            <Clock3 className="size-[18px]" />
            <span>Product features</span>
          </Link>
        )}
      </div>
      <div className="panel-account p-3">
        <div className="panel-connect-profile">
          <ConnectProfile />
        </div>
        <div className="panel-account-row flex items-center gap-3 rounded-xl p-2">
          <Avatar name={user?.name} src={user?.avatarUrl} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user?.name}</p>
            <p className="truncate text-xs text-muted">{user?.organization?.name ?? user?.email}</p>
          </div>
          <button onClick={() => setConfirmLogout(true)} className="rounded-lg p-2 text-subtle hover:bg-surface-2 hover:text-rose-600" aria-label="Logout">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
  return (
    <div
      data-sidebar={railCollapsed ? 'collapsed' : 'expanded'}
      className={cn('workspace-shell min-h-dvh', ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(user?.role ?? '') && 'broker-workspace')}
    >
      <aside aria-label="Workspace sidebar" className="panel-sidebar fixed inset-y-0 left-0 z-30 hidden border-r lg:block">
        {sidebar}
      </aside>
      <Sheet open={open} onOpenChange={setOpen} title="Workspace navigation" side="left" className="panel-drawer max-w-[280px]">
        {sidebar}
      </Sheet>
      <div className="panel-main">
        <header className="panel-topbar sticky top-0 z-20 flex min-h-16 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6">
          <button className="rounded-xl p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">
            <Menu className="size-5" />
          </button>
          <button
            type="button"
            className="panel-collapse-control panel-topbar-control hidden lg:grid"
            onClick={toggleSidebar}
            aria-label={railCollapsed ? 'Expand workspace navigation' : 'Collapse workspace navigation'}
            aria-expanded={!railCollapsed}
          >
            {railCollapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
          </button>
          <div className="panel-topbar-search min-w-0 flex-1">
            {headerExtra ?? (
              <button type="button" className="panel-search-launcher" aria-label="Find a module or tool" onClick={focusWorkspaceSearch}>
                <Search className="size-5" />
                <span>Find a module or tool</span>
                <kbd>⌘ K</kbd>
              </button>
            )}
          </div>
          <div id="workspace-assistant-slot" className="flex shrink-0 items-center" />
          <WorkspaceProductTour />
          <LanguagePicker />
          <ThemeToggle />
          <NotificationsBell href={notificationsHref} />
          <Link
            href={accountHref}
            aria-label="My account"
            className="panel-topbar-account hidden shrink-0 rounded-full sm:block"
            title={user?.name ?? 'My account'}
          >
            <Avatar name={user?.name} src={user?.avatarUrl} size={40} />
          </Link>
        </header>
        <Suspense>
          <MobileWorkspaceShortcuts groups={groups} onNavigate={() => setOpen(false)} />
        </Suspense>
        <main className="workspace-content w-full px-3 py-4 sm:px-6 lg:px-7">
          <ModuleAccess>{children}</ModuleAccess>
        </main>
      </div>
      <Dialog
        open={confirmLogout}
        onOpenChange={setConfirmLogout}
        title="Log out of BrokerIQ?"
        description="Are you sure you want to log out of your account?"
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setConfirmLogout(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmLogout(false);
                logout();
              }}
            >
              Log out
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted">You will need to sign in again to access your workspace, leads and inventory.</p>
      </Dialog>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  const path = usePathname();
  const Icon = /team|agent/.test(path)
    ? UsersRound
    : /kyc|privacy|consent|permission/.test(path)
      ? ShieldCheck
      : /requirement|lead|task|review/.test(path)
        ? ClipboardList
        : /chat|inbox|message/.test(path)
          ? MessageSquare
          : /capture|import|agreement|pdf/.test(path)
            ? FileText
            : /setting|integration|automation/.test(path)
              ? Settings
              : Building2;
  return (
    <div className="workspace-page-header mb-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="workspace-icon-tile">
          <Icon className="size-6" />
        </span>
        <div className="min-w-0">
          <h1 className="[overflow-wrap:anywhere] font-display text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-0.5 max-w-3xl [overflow-wrap:anywhere] text-xs sm:text-sm leading-relaxed text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="workspace-page-actions flex shrink-0 flex-wrap items-center gap-2 sm:max-w-[50%]">{actions}</div>}
    </div>
  );
}
