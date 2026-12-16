import { moduleForPath } from './modules';

type Surface = NonNullable<Parameters<typeof moduleForPath>[1]>;
type Rule = readonly [pattern: RegExp, owner: string];

/** Ownership for support and discovery. Existing module policies still govern route and job access. */
const ownership: Record<Surface, readonly Rule[]> = {
  api: [
    [/^\/owner\/properties(?:\/|$)/, 'owners'],
    [/^\/broker\/reviews(?:\/|$)/, 'marketplace'],
    [/^\/broker\/(?:listings|inventory-overview|share-kit)(?:\/|$)/, 'inventory'],
    [/^\/public\/(?:share-kit|inventory-client-links)(?:\/|$)/, 'inventory'],
    [/^\/(?:leads\/[^/]+\/calls?|calls|webhooks\/exotel)(?:\/|$)/, 'leads'],
    [/^\/(?:broker\/social-posts|webhooks\/social)(?:\/|$)/, 'social_autopost'],
    [/^\/me\/(?:tenant-profile|work-email)(?:\/|$)/, 'consumer'],
    [/^\/me\/(?:contacts|data|location)(?:\/|$)/, 'account'],
    [/^\/me\/tokens(?:\/|$)/, 'visit_tokens'],
    [/^\/me\/(?:notification-images|notifications|push-tokens)(?:\/|$)/, 'notifications'],
    [/^\/(?:admin\/)?feedback(?:\/|$)/, 'feedback'],
  ],
  web: [
    [/^\/(?:admin\/|broker\/)?feedback(?:\/|$)/, 'feedback'],
    [/^\/tools\/fair-rent(?:\/|$)/, 'fair_rent'],
    [/^\/sign\/[^/]+$/, 'agreement_esign'],
    [/^\/o\/[^/]+$/, 'owner_reports'],
    [/^\/i\/[^/]+$/, 'inspections'],
    [/^\/shortlist\/[^/]+$/, 'compare_shortlist'],
  ],
  job: [
    [/^owners\.renewal-notification$/, 'owners'],
    [/^cobroking\.notice$/, 'cobroking'],
  ],
};

export function workflowOwnerForPath(path: string, surface: Surface = 'web'): string | null {
  const clean = path.split('?')[0].replace(/\/$/, '') || '/';
  const registered = ownership[surface].find(([pattern]) => pattern.test(clean));
  if (registered) return registered[1];
  const policy = moduleForPath(clean, surface);
  return policy === 'legacy' ? null : policy;
}
