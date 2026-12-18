import { z } from 'zod';
import { GROWTH_FEATURES, SCREEN_CAPTURE_PROTECTION } from './features';

export const moduleStateSchema = z.enum(['ACTIVE', 'COMING_SOON', 'HIDDEN']);
export const modulePolicySchema = z.object({
  state: moduleStateSchema,
  roles: z.array(z.enum(['SUPER_ADMIN', 'BROKER_ADMIN', 'BROKER_AGENT', 'USER', 'MODERATOR', 'SUPPORT'])).max(6),
});
export type ModulePolicy = z.infer<typeof modulePolicySchema>;
export type ModulePolicies = Record<string, ModulePolicy>;
export interface PlatformModule {
  key: string;
  name: string;
  description: string;
  href?: string;
  routes: string[];
  api: string[];
  jobs: string[];
  defaultState: ModulePolicy['state'];
}
const core = (key: string, name: string, description: string, href: string, routes: string[], api: string[], jobs: string[] = []): PlatformModule => ({
  key,
  name,
  description,
  href,
  routes,
  api,
  jobs,
  defaultState: 'ACTIVE',
});
const workflowDescriptions: Readonly<Record<string, string>> = {
  deals: 'Manage deals, commission, invoices and payment records',
  broker_referrals: 'Invite broker firms and track their invitations',
  billing: 'View your plan, usage and payment history',
  reports: 'Review pipeline, inventory and team performance',
  legacy_ai: 'Review and preserve drafts from earlier AI tools',
  marketplace: 'Find, compare and share property listings',
  campaigns: 'Prepare, approve and schedule campaigns',
  cobroking: 'Manage network collaborations, visits and payouts',
  social_autopost: 'Prepare, approve and schedule property posts',
  legacy: 'Compatibility policy for supported shared workflows',
};
const future = (key: string, name: string, routes: string[], api: string[], jobs: string[] = []): PlatformModule => ({
  key,
  name,
  description: workflowDescriptions[key] ?? 'Upcoming feature • आने वाली सुविधा',
  routes,
  api,
  jobs,
  defaultState: 'COMING_SOON',
});
const featurePaths: Record<string, [string[], string[]]> = {
  tenant_requirements: [['/requirements'], ['/requirements']],
  slot_booking: [['/visit-slots'], ['/broker/visit-slots']],
  visit_tokens: [['/broker/tokens', '/tokens'], ['/broker/tokens']],
  locality_reviews: [['/locality-reviews'], ['/localities']],
  flatmates: [['/flatmates'], ['/flatmates']],
  rent_agreement: [
    ['/broker/agreements', '/agreements'],
    ['/agreements', '/public/agreements'],
  ],
  move_in_services: [['/services'], ['/services', '/public/services']],
  whatsapp_bot: [
    ['/broker/whatsapp-search', '/whatsapp-search'],
    ['/wabot', '/broker/whatsapp-search', '/public/wabot'],
  ],
  photo_branding: [['/photo-branding'], ['/broker/branding']],
  visiting_card: [['/visiting-card'], ['/public/card', '/broker/visiting-card']],
  comparison_pdf: [['/comparisons'], ['/broker/comparisons', '/public/comparisons']],
  broker_reports: [
    ['/broker/reports', '/reports'],
    ['/broker/reports', '/public/reports'],
  ],
  owner_reports: [[], ['/public/owner-report']],
  rent_tracker: [['/my-rent'], ['/me/rent', '/public/rent-receipts']],
  inspections: [['/inspection'], ['/public/inspections']],
  fair_rent: [['/fair-rent', '/tools/fair-rent'], ['/public/fair-rent']],
  video_visits: [[], ['/video-visits', '/public/video-visits']],
  agreement_esign: [[], ['/public/sign']],
  compare_shortlist: [
    ['/compare', '/shortlist'],
    ['/public/compare', '/public/shortlist', '/me/shortlist'],
  ],
  web_push: [[], ['/public/webpush-key']],
  referrals: [['/invite', '/account/invite'], ['/me/referral']],
  sale_listings: [
    ['/projects', '/broker/projects'],
    ['/public/projects', '/broker/projects', '/me/project-reservations', '/webhooks/project-booking-stripe'],
  ],
};

/** One registry drives web/native navigation, HTTP authorization and worker execution. */
export const PLATFORM_MODULES: PlatformModule[] = [
  core(
    'consumer',
    'User marketplace • ग्राहक पोर्टल',
    'Rental discovery, owner listings and customer journeys',
    '/user',
    ['/user', '/account', '/rent', '/buy', '/plots', '/commercial', '/property', '/localities', '/locality', '/post-property', '/brokers'],
    [
      '/listings',
      '/enquiries',
      '/chat',
      '/me/dashboard',
      '/me/saved-searches',
      '/me/enquiries',
      '/public/homepage',
      '/public/stats',
      '/public/suggest',
      '/public/seo',
      '/public/seo-combos',
      '/public/contact',
      '/public/share',
      '/public/share-kit',
      '/brokers',
    ],
  ),
  core(
    'today',
    'Today • आज का काम',
    'Follow-ups, visits and next actions',
    '/broker',
    ['/broker/dashboard', '/broker/activity', '/broker/performance'],
    ['/broker/dashboard', '/broker/today', '/broker/performance'],
  ),
  core(
    'directory',
    'Area Directory • क्षेत्र निर्देशिका',
    'Gurugram societies, apartments and commercial projects; map and list',
    '/broker/inventory/directory',
    ['/broker/inventory/directory'],
    ['/area-directory'],
  ),
  core(
    'inventory',
    'Inventory • इन्वेंटरी',
    'Property ledger, units, contacts and source review',
    '/broker/inventory',
    ['/broker/inventory', '/broker/scanner', '/broker/listings', '/broker/publications'],
    ['/inventory', '/inventory-pdf', '/listings', '/broker/share-kit', '/ai/scan', '/media/property-video'],
    ['import.pdf', 'inventory.pdf.bulk', 'inventory.access-notification', 'inventory.survey-whatsapp', 'property.video.extract'],
  ),
  core(
    'leads',
    'Leads & Requirements • लीड्स',
    'Requirements, pipeline, matches, follow-ups and visits',
    '/broker/leads',
    ['/broker/leads', '/broker/pipeline', '/broker/follow-ups', '/broker/visits'],
    ['/leads', '/follow-ups', '/visits', '/requirements/broker', '/broker-requirements'],
    ['lead.score', 'lead.assignment-notification', 'lead.assignment-mobile'],
  ),
  core(
    'inbox',
    'Inbox • इनबॉक्स',
    'WhatsApp and shared text or images',
    '/broker/inbox',
    ['/broker/inbox', '/broker/imports', '/broker/whatsapp-broadcast'],
    ['/whatsapp', '/broker/whatsapp', '/webhooks/whatsapp', '/messaging', '/webhooks/textbee', '/webhooks/gmail', '/chat', '/imports'],
    [
      'import.extract',
      'whatsapp.event',
      'whatsapp.broadcast-recipient',
      'whatsapp.photo-stage',
      'sms.dispatch',
      'sms.event',
      'sms.notify',
      'gmail.dispatch',
      'gmail.notify',
      'gmail.sync',
    ],
  ),
  core(
    'automation',
    'Automation & Housing • ऑटोमेशन',
    'Portal lead sync, rules and execution history',
    '/broker/automations',
    ['/broker/automations', '/broker/connectors'],
    ['/automations', '/broker/connectors', '/broker/portal-pack', '/broker/integrations', '/webhooks/leads', '/webhooks/meta-leads', '/connect'],
    [
      'automation.action',
      'automation.reminder-push',
      'automation.visit-reminder',
      'connector.',
      'organic.discovery',
      'organic.collect',
      'organic.enrich',
      'organic.publish',
      'organic.delivery',
      'organic.ready',
      'organic.manual-transfer',
      'connect.process',
      'connect.purge',
      'connect.retention',
    ],
  ),
  future(
    'deals',
    'Deals & invoices',
    ['/broker/deals', '/broker/invoices', '/invoices'],
    ['/deals', '/invoices', '/broker/invoices', '/broker/payment-settings', '/public/invoices'],
    ['deal.closed'],
  ),
  core('team', 'Team & agents', 'Invite sub-agents, manage firm members and assigned leads', '/broker/team', ['/broker/team'], ['/broker/team']),
  core(
    'kyc',
    'KYC Verification',
    'Identity and document verification for agents',
    '/broker/kyc',
    ['/broker/kyc', '/agent-kyc'],
    ['/broker/team/agent-kyc', '/broker/team/agent-kyc/mine', '/broker/firm-kyc'],
    ['kyc.reminder.delivery', 'kyc.reminder.cycle'],
  ),
  core(
    'time_logging',
    'Time Logging • समय ट्रैकिंग',
    'Agent punch in/out, shift intervals and GPS location tracking',
    '/broker/team/time-logging',
    ['/broker/team/time-logging'],
    ['/time-logging'],
  ),
  future('broker_referrals', 'Invite other broker firms', ['/broker/invite-brokers'], ['/broker-invites', '/broker/invites', '/broker/referrals']),
  {
    ...future('billing', 'Billing & subscriptions', ['/broker/billing', '/boost'], ['/billing', '/broker/billing', '/subscriptions', '/payments', '/boosts']),
    jobs: ['billing.'],
  },
  future(
    'reports',
    'Analytics & reports',
    ['/broker/analytics', '/broker/reports'],
    ['/broker/analytics', '/broker/reports', '/broker/weekly-report', '/broker/rank'],
  ),
  core(
    'owners',
    'Owners & leases',
    'Owner contacts, private properties, leases and rental operations',
    '/broker/owners',
    ['/broker/owners', '/owners'],
    ['/owners', '/leases', '/owner/leases', '/broker/owners', '/broker/tenancies', '/broker/rent-payments'],
  ),
  {
    ...future('assistant', 'AI assistant', ['/assistant'], ['/assistant']),
    description: 'Role-scoped workspace search and confirmed actions',
    defaultState: 'ACTIVE',
  },
  future('legacy_ai', 'Legacy AI tools', [], ['/ai', '/listings/ai']),
  future(
    'marketplace',
    'Future marketplace extensions',
    [
      '/account',
      '/buy',
      '/rent',
      '/plots',
      '/commercial',
      '/compare',
      '/tools',
      '/projects',
      '/localities',
      '/property',
      '/for-brokers',
      '/post-property',
      '/search',
      '/broker/reviews',
    ],
    ['/public', '/brokers', '/broker/reviews', '/enquiries', '/requirements', '/services', '/community', '/trust', '/rentals', '/referrals', '/growth', '/kyc'],
  ),
  future('campaigns', 'Campaigns', ['/broker/campaigns', '/campaigns'], ['/campaigns', '/broker/campaigns'], ['campaign.batch']),
  future('cobroking', 'Co-broking network', ['/broker/network', '/network'], ['/cobroking', '/public/cobroking-options']),
  future(
    'social_autopost',
    'Social publishing',
    ['/social', '/broker/social'],
    ['/social', '/broker/social'],
    ['social.post', 'social.publish', 'social.status'],
  ),
  future('legacy', 'Other future workflows', [], []),
  ...GROWTH_FEATURES.filter((f) => !['campaigns', 'cobroking', 'social_autopost', SCREEN_CAPTURE_PROTECTION].includes(f.key)).map((f): PlatformModule => ({
    key: f.key,
    name: f.name,
    description: f.description,
    routes: featurePaths[f.key]?.[0] ?? [],
    api: featurePaths[f.key]?.[1] ?? [],
    jobs: [],
    defaultState: ['tenant_requirements', 'slot_booking'].includes(f.key) ? 'ACTIVE' : 'COMING_SOON',
  })),
];

export const defaultModulePolicies = (): ModulePolicies =>
  Object.fromEntries(
    PLATFORM_MODULES.map((m) => [
      m.key,
      {
        state: m.defaultState,
        roles: [
          'SUPER_ADMIN',
          'BROKER_ADMIN',
          ...([
            'assistant',
            'consumer',
            'today',
            'leads',
            'inbox',
            'inventory',
            'kyc',
            'tenant_requirements',
            'slot_booking',
            'time_logging',
            'visit_tokens',
            'visiting_card',
            'comparison_pdf',
          ].includes(m.key)
            ? ['BROKER_AGENT' as const]
            : []),
          ...([
            'assistant',
            'consumer',
            'tenant_requirements',
            'slot_booking',
            'locality_reviews',
            'commute',
            'flatmates',
            'compare_shortlist',
            'fair_rent',
            'video_visits',
            'web_push',
            'referrals',
            'sale_listings',
            'rent_agreement',
            'rent_tracker',
            'agreement_esign',
            'move_in_services',
            'visiting_card',
          ].includes(m.key)
            ? ['USER' as const]
            : []),
          ...(m.key === 'assistant' ? ['MODERATOR' as const, 'SUPPORT' as const] : []),
        ] as ModulePolicy['roles'],
      },
    ]),
  );
const prefixMatches = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/') || (prefix.endsWith('.') && path.startsWith(prefix));
export function moduleForPath(path: string, surface: 'web' | 'api' | 'job' = 'web'): string | null {
  const clean = path.split('?')[0].replace(/\/$/, '') || '/';
  if (surface === 'web' && /^\/user\/account\/(flatmates|rent|agreements|services|invite)(\/|$)/.test(clean))
    return (
      { flatmates: 'flatmates', rent: 'rent_tracker', agreements: 'rent_agreement', services: 'move_in_services', invite: 'referrals' } as Record<
        string,
        string
      >
    )[clean.split('/')[3]];
  if (surface === 'web' && clean === '/user/account/project-reservations') return 'sale_listings';
  if (surface === 'web' && clean === '/broker') return 'today';
  if (surface === 'web' && (clean === '/broker/kyc' || prefixMatches(clean, '/broker/kyc') || clean === '/agent-kyc' || clean === '/kyc')) return 'kyc';
  if (surface === 'api' && (clean === '/broker/firm-kyc' || prefixMatches(clean, '/broker/firm-kyc'))) return 'kyc';
  if (
    surface === 'web' &&
    [
      '/login',
      '/register',
      '/signup',
      '/forgot-password',
      '/invite',
      '/broker/settings',
      '/broker/upcoming',
      '/broker/onboarding',
      '/broker/notifications',
      '/broker/privacy',
      '/broker/feedback',
      '/feedback',
      '/notification',
    ].some((p) => prefixMatches(clean, p))
  )
    return null;
  if (surface === 'web' && (clean === '/' || prefixMatches(clean, '/admin'))) return null;
  if (
    surface === 'api' &&
    [
      '/auth',
      '/health',
      '/admin',
      '/connect/profile',
      '/media',
      '/invites',
      '/broker-invites/check',
      '/broker-invites/status',
      '/broker/profile',
      '/broker/onboarding',
      '/broker/business-hours',
      '/broker/webhook-key',
      '/public/photo-galleries',
      '/public/inventory-client-links',
      '/public/config',
      '/public/screen-capture-protection',
      '/public/taxonomies',
      '/public/localities',
      '/public/client-errors',
      '/public/pages',
      '/public/faqs',
      '/feedback',
    ].some((p) => prefixMatches(clean, p))
  )
    return null;
  if (
    surface === 'api' &&
    (clean === '/me' || ['/me/push-tokens', '/me/notifications', '/me/uploads', '/me/privacy', '/me/consent'].some((p) => prefixMatches(clean, p)))
  )
    return null;
  if (surface === 'api' && (clean === '/me/visits' || clean.startsWith('/me/visits/') || /^\/listings\/[^/]+\/(slots|book-visit)$/.test(clean)))
    return 'slot_booking';
  if (surface === 'api' && (prefixMatches(clean, '/chat') || prefixMatches(clean, '/me/tokens'))) return 'consumer';
  // Core customer requirements must precede the legacy marketplace catch-all.
  if (surface === 'api' && (clean === '/requirements' || clean.startsWith('/requirements/'))) return 'tenant_requirements';
  if (surface === 'api' && prefixMatches(clean, '/listings/ai')) return 'legacy_ai';
  if (surface === 'api' && (clean === '/listings' || clean.startsWith('/listings/'))) return 'consumer';
  if (surface === 'web' && (clean === '/user' || clean.startsWith('/user/'))) return 'consumer';
  const field = surface === 'api' ? 'api' : surface === 'job' ? 'jobs' : 'routes';
  const candidates = PLATFORM_MODULES.flatMap((m) => m[field].filter((p) => prefixMatches(clean, p)).map((p) => ({ key: m.key, length: p.length })));
  return candidates.sort((a, b) => b.length - a.length)[0]?.key ?? 'legacy';
}
export function moduleAllowed(policies: ModulePolicies | undefined, key: string, role: string) {
  const policy = policies?.[key] ?? defaultModulePolicies()[key];
  return (
    !!policy && policy.state === 'ACTIVE' && policy.roles.includes((role === 'PUBLIC' && key === 'consumer' ? 'USER' : role) as ModulePolicy['roles'][number])
  );
}

/** Presentation only: upcoming roadmap items are visible to every role, never authorized by this list. */
export function catalogModules(policies: ModulePolicies | undefined, role: string) {
  const defaults = defaultModulePolicies();
  return PLATFORM_MODULES.filter((module) => module.key !== 'legacy' && module.key !== 'legacy_ai' && module.key !== 'directory').flatMap<
    PlatformModule & { state: 'COMING_SOON' | 'ACTIVE' }
  >((module) => {
    const policy = policies?.[module.key] ?? defaults[module.key];
    if (policy.state === 'COMING_SOON') return [{ ...module, state: 'COMING_SOON' as const }];
    return moduleAllowed(policies, module.key, role) ? [{ ...module, state: 'ACTIVE' as const }] : [];
  });
}
