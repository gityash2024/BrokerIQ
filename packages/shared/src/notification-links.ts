import { isPropertyGalleryToken } from './property-gallery-token';
import { savedSearchParams } from './saved-searches';
import { type ModulePolicies } from './modules';
import { brokerWorkspaceGroups, nativeDashboardPath, workspaceHrefAllowed } from './workspace-navigation';

const publicOrigin = 'https://brokeriq.mymultimeds.com';
const id = '[A-Za-z0-9_-]+';

const savedSearchRoutes: Record<string, { purpose: string; category: string }> = {
  '/rent': { purpose: 'RENT', category: 'RESIDENTIAL' },
  '/user/commercial': { purpose: 'RENT', category: 'COMMERCIAL' },
  '/buy': { purpose: 'SALE', category: 'RESIDENTIAL' },
  '/plots': { purpose: 'SALE', category: 'PLOT' },
};

function nativeMarketplaceSearch(path: string) {
  const [base, search] = path.split('?');
  if (base === '/user/search') return path.replace('/user/search', '/(user)/search');
  if (!Object.hasOwn(savedSearchRoutes, base)) return null;
  const params = savedSearchParams(Object.fromEntries(new URLSearchParams(search)));
  const route = savedSearchRoutes[base]!;
  const category = base === '/buy' && params.category === 'COMMERCIAL' ? 'COMMERCIAL' : route.category;
  const query = new URLSearchParams({ ...params, ...route, category });
  return '/(user)/search?' + query.toString();
}

/** Reject protocol-relative URLs, encoded separators/control characters and unexpected schemes. */
export function notificationPath(value: string | null | undefined, origin = publicOrigin): string | null {
  if (!value || value.length > 9216 || /[\\\u0000-\u0020\u007f]/.test(value) || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) return null;
  try {
    if (value.startsWith('//')) return null;
    const url = new URL(value, origin);
    if (url.username || url.password || ![new URL(origin).origin, publicOrigin].includes(url.origin)) return null;
    if (value.length > 2048 && !(url.pathname.startsWith('/photos/') && isPropertyGalleryToken(url.pathname.slice('/photos/'.length)))) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

/** Native OS intents also use brokeriq://host/path, whereas Expo routes use /host/path. */
export function normalizeNativeIntent(value: string): string {
  try {
    if (value.startsWith('brokeriq:')) {
      const url = new URL(value);
      if (url.protocol !== 'brokeriq:' || url.username || url.password) return '/';
      if (url.hostname === 'expo-sharing' && (!url.pathname || url.pathname === '/')) return '/handle-share';
      value = '/' + [url.hostname, url.pathname.replace(/^\//, '')].filter(Boolean).join('/') + url.search;
    }
    const path = notificationPath(value);
    if (!path) return '/';
    if (path === '/') return '/';
    if (path.startsWith('/photos/') && isPropertyGalleryToken(path.split('?')[0].slice('/photos/'.length))) return path;
    if (path === '/expo-sharing') return '/handle-share';
    if (/^\/notification(?:\?|$)/.test(path)) return path.replace('/notification', '/notifications');
    if (/^\/user\/property\/[A-Za-z0-9_-]+(?:\?|$)/.test(path)) return path.replace('/user/property/', '/property/');
    if (path === '/user' || path === '/user/') return '/(user)/home';
    const search = nativeMarketplaceSearch(path);
    if (search) return search;
    if (/^\/projects(?:\?|$)/.test(path)) return path.replace('/projects', '/sale-projects');
    if (/^\/projects\/[A-Za-z0-9_-]+(?:\?|$)/.test(path)) return path.replace('/projects/', '/project/');
    if (/^\/broker\/projects(?:\?|$)/.test(path)) return path.replace('/broker/projects', '/broker-projects');
    if (/^\/user\/account\/project-reservations(?:\?|$)/.test(path)) return path.replace('/user/account/project-reservations', '/project-reservations');
    if (path === '/broker' || path === '/broker/') return '/(broker)/dashboard';
    // Canonicalize known workspace URLs; NativeModuleGate checks the current runtime policy and role.
    if (/^\/broker\/(?:analytics|reports|billing|social|invite-brokers)(?:\?|$)/.test(path)) return path.replace('/broker/', '/');
    if (
      /^\/broker(?:\?|$)/.test(path) ||
      /^\/broker\/(?:leads|inventory|inbox|kyc|settings|publications|team|listings|imports|follow-ups|visits|pipeline|deals|invoices|analytics|reports|billing|activity|performance)(?:\/|\?|$)/.test(
        path,
      )
    )
      return notificationDestination(path, 'BROKER_ADMIN', true) ?? '/notifications';
    if (/^\/(?:\((?:broker|user)\)\/)?(?:home|search|saved|messages|profile|dashboard|inventory|leads|inbox|kyc|automations)(?:\?|$)/.test(path)) return path;
    if (/^\/(?:property|locality|broker|lead|inventory|chat|wa|import-review|project)\/[A-Za-z0-9_-]+(?:\?|$)/.test(path)) return path;
    if (/^\/(?:broker\/)?campaigns(?:\/(?:new|[A-Za-z0-9_-]+)(?:\/edit)?)?(?:\?|$)/.test(path)) return path.replace(/^\/broker\//, '/');
    const screens = new Set([
      'login',
      'connect-approve',
      'onboarding',
      'data-consent',
      'handle-share',
      'broker-onboarding',
      'broker-settings',
      'agent-kyc',
      'add-lead',
      'lead-share-photos',
      'requirements',
      'requirement-edit',
      'follow-ups',
      'visits',
      'notifications',
      'capture',
      'scanner',
      'listing-scanner',
      'drafts',
      'feedback',
      'enquiries',
      'my-visits',
      'my-listings',
      'post-property',
      'publish-rental',
      'inventory-edit',
      'inventory-client-links',
      'publication-reviews',
      'time-logging',
      'team',
      'performance',
      'leaderboard',
      'connectors',
      'pipeline',
      'area-directory',
      'edit-profile',
      'privacy',
      'invite',
      'product-tools',
      'dashboard-records',
      'deals',
      'invoices',
      'tokens',
      'network',
      'owners',
      'analytics',
      'invite-brokers',
      'reports',
      'billing',
      'social',
      'flatmates',
      'services',
      'my-rent',
      'sale-projects',
      'broker-projects',
      'project-reservations',
      'customer-requirements',
    ]);
    return screens.has(path.slice(1).split('?')[0]) ? path : '/';
  } catch {
    return '/';
  }
}

export function notificationInbox(role: string, native = false) {
  return native
    ? '/notifications'
    : role === 'SUPER_ADMIN'
      ? '/admin/notifications'
      : ['BROKER_ADMIN', 'BROKER_AGENT', 'SUB_BROKER_ADMIN'].includes(role)
        ? '/broker/notifications'
        : '/user/account/notifications';
}

/** A discovery guard only: every target API must still authorize the current record owner. */
export function notificationDestination(
  value: string | null | undefined,
  role: string,
  native: boolean,
  policies?: ModulePolicies,
  origin = publicOrigin,
): string | null {
  let path = notificationPath(value, origin);
  if (!path) return null;
  // A legacy producer used a native inventory URL in website notifications.
  const legacyInventory = path.match(new RegExp(`^/inventory/(${id})$`));
  if (legacyInventory) path = `/broker/inventory?item=${legacyInventory[1]}`;
  if (!workspaceHrefAllowed(policies, role, path)) return null;
  const [base, query] = path.split('?');
  const suffix = query ? '?' + query : '';
  const match = (pattern: string) => base.match(new RegExp(pattern))?.[1];
  const search = nativeMarketplaceSearch(path);
  if (search) return native ? search : path;
  const known =
    /^\/(?:broker(?:\/(?:inventory|imports|leads|pipeline|follow-ups|visits|inbox|kyc|settings|team|publications|listings|deals|invoices|tokens|network|owners|analytics|reports|billing|social|invite-brokers|activity|performance)(?:\/[A-Za-z0-9_-]+)*)?|admin\/(?:notifications|moderation|kyc|feedback|services|locality-reviews|enquiries|support)|(?:user\/)?account(?:\/(?:notifications|messages|profile|enquiries|listings|visits|rent|flatmates|services|invite|saved|searches|activity))?|(?:user\/)?property\/[A-Za-z0-9_-]+|feedback(?:\/[A-Za-z0-9_-]+)?)$/.test(
      base,
    );
  if (!known) return null;
  if (!native) return path;
  const inventory = new URLSearchParams(query).get('item');
  if (base === '/broker/inventory' && inventory && new RegExp(`^${id}$`).test(inventory)) return '/inventory/' + inventory;
  // Specific workspace routes precede /leads/:id (requirements is not a lead id).
  const dashboard = nativeDashboardPath(path);
  if (dashboard) return dashboard;
  const privateProperty = match(`^/broker/inventory/(${id})$`);
  if (privateProperty) return '/inventory/' + privateProperty + suffix;
  if (base === '/broker/inventory') return '/(broker)/inventory' + suffix;
  if (base === '/broker/kyc' && new URLSearchParams(query).get('view') === 'mine') return '/agent-kyc';
  const lead = match(`^/broker/leads/(${id})$`);
  if (lead) return '/lead/' + lead + suffix;
  const property = match(`^/(?:user/)?property/(${id})$`);
  if (property) return '/property/' + property + suffix;
  if (base === '/broker/inbox' || base === '/account/messages' || base === '/user/account/messages') {
    const params = new URLSearchParams(query);
    const conversation = params.get('c');
    if (conversation && new RegExp(`^${id}$`).test(conversation))
      return (base.includes('/broker/') && params.get('channel') !== 'CHAT' ? '/wa/' : '/chat/') + conversation;
    return base.includes('/broker/') ? '/(broker)/inbox' : '/(user)/messages';
  }
  const workspace = brokerWorkspaceGroups(policies, role)
    .flatMap((g) => g.links)
    .find((l) => l.href === base);
  if (workspace?.nativeHref) return workspace.nativeHref + suffix;
  const routes: Record<string, string> = {
    '/broker': '/(broker)/dashboard',
    '/broker/settings': '/broker-settings',
    '/broker/tokens': '/tokens',
    '/account/profile': '/edit-profile',
    '/user/account/profile': '/edit-profile',
    '/account/enquiries': '/enquiries',
    '/user/account/enquiries': '/enquiries',
    '/account/listings': '/my-listings',
    '/user/account/listings': '/my-listings',
    '/account/visits': '/my-visits',
    '/user/account/visits': '/my-visits',
    '/account/rent': '/my-rent',
    '/user/account/rent': '/my-rent',
    '/account/flatmates': '/flatmates',
    '/user/account/flatmates': '/flatmates',
    '/account/services': '/services',
    '/user/account/services': '/services',
    '/account/invite': '/invite',
    '/broker/network': '/network',
    '/broker/owners': '/owners',
    '/broker/analytics': '/analytics',
    '/broker/reports': '/reports',
    '/broker/invite-brokers': '/invite-brokers',
    '/broker/billing': '/billing',
    '/feedback': '/feedback',
  };
  if (routes[base]) return routes[base] + suffix;
  const feedback = match(`^/feedback/(${id})$`);
  if (feedback) return '/feedback?record=' + feedback;
  // Unsupported native destinations remain reviewable in the inbox, never an unmatched route.
  return null;
}
