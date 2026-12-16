import { moduleForPath } from '@brokeriq/shared';

/** Only the explicitly supported platform location monitor is native-admin capable. */
export function nativePlatformMonitorAllowed(path: string, role: string) {
  return role === 'SUPER_ADMIN' && path === '/time-logging';
}
export function nativeHomeForRole(role?: string) {
  if (!role || role === 'USER') return '/(user)/home' as const;
  if (role === 'PROPERTY_OWNER') return '/owner-properties' as const;
  if (role === 'SUPER_ADMIN') return '/time-logging' as const;
  return ['BROKER_ADMIN', 'SUB_BROKER_ADMIN', 'BROKER_AGENT'].includes(role) ? ('/(broker)/dashboard' as const) : ('/login' as const);
}

export const nativeConsumerPath =
  /^\/(home|search|saved|messages|profile|property|locality|broker|post-property|my-listings|my-visits|enquiries|customer-requirements|customer-overview|sale-projects|project|project-reservations|agreements|my-rent|flatmates|services|fair-rent|compare|invite|chat)(\/|$)/;
export const nativeGuestPath = /^\/(home|search|profile|property|locality|broker|sale-projects|project|services|fair-rent|compare)(\/|$)/;
const consumerTools: Partial<Record<string, string>> = {
  '/sale-projects': 'sale_listings',
  '/project': 'sale_listings',
  '/project-reservations': 'sale_listings',
  '/agreements': 'rent_agreement',
  '/my-rent': 'rent_tracker',
  '/flatmates': 'flatmates',
  '/services': 'move_in_services',
  '/fair-rent': 'fair_rent',
  '/compare': 'compare_shortlist',
  '/invite': 'referrals',
};

export function nativeModuleKey(path: string) {
  if (path === '/team' || path === '/team-invite' || path.startsWith('/team-member/') || path === '/leaderboard' || path.startsWith('/agent-assignments/'))
    return 'team';
  if (path === '/performance') return 'today';
  if (path === '/time-logging') return 'time_logging';
  if (path === '/agent-kyc' || path === '/kyc') return 'kyc';
  if (path === '/broker-projects') return 'sale_listings';
  const tool = consumerTools['/' + path.split('/')[1]];
  if (tool) return tool;
  if (nativeConsumerPath.test(path))
    return path.startsWith('/my-visits') ? 'slot_booking' : path.startsWith('/customer-requirements') ? 'tenant_requirements' : 'consumer';
  if (path === '/area-directory') return 'inventory';
  if (path === '/inventory-client-links') return 'inventory';
  if (path === '/pdf-inventory') return 'inventory';
  if (path === '/inventory-listings') return 'consumer';
  if (/^\/(inventory(?:-edit|-ledger|-survey)?|publish-rental|publication-reviews|scanner|listing-scanner)(\/|$)/.test(path)) return 'inventory';
  if (/^\/(lead|leads|add-lead|lead-share-photos|schedule-visit|pipeline|follow-ups|visits|visits-maps|requirements|requirement-edit)(\/|$)/.test(path))
    return 'leads';
  if (/^\/(inbox|capture|import-review|wa|whatsapp-broadcast)(\/|$)/.test(path)) return 'inbox';
  if (/^\/(automations|connectors)(\/|$)/.test(path)) return 'automation';
  if (/^\/(deals|invoices)(\/|$)/.test(path)) return 'deals';
  if (path === '/invite-brokers') return 'broker_referrals';
  if (path === '/analytics' || path === '/reports') return 'reports';
  if (path === '/billing') return 'billing';
  return path === '/dashboard' ? 'today' : (moduleForPath(path, 'web') ?? 'legacy');
}
