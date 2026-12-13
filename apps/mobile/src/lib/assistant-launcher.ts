import { hasDelegatedAccess, moduleAllowed, type AuthUser } from '@brokeriq/shared';
import type { useConfig } from './config';

export const OPEN_NATIVE_ASSISTANT = 'brokeriq:open-native-assistant';
const hidden = ['/login', '/onboarding', '/data-consent', '/scanner', '/post-property'];

export function nativeAssistantEnabled(user: AuthUser | null | undefined, config: Pick<ReturnType<typeof useConfig>, 'loaded' | 'modules'>, pathname: string) {
  if (!user || hidden.some((path) => pathname.startsWith(path)) || pathname.startsWith('/chat/') || pathname.startsWith('/wa/')) return false;
  const role = user.role === 'PROPERTY_OWNER' ? 'USER' : user.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : user.role;
  return config.loaded && moduleAllowed(config.modules, 'assistant', role) && hasDelegatedAccess(user, 'assistant', 'view');
}

/** Keep forms and compact workspace actions clear; the assistant remains available from More. */
export const nativeAssistantUsesMenu = (pathname: string) =>
  ['/inventory', '/inventory-client-links', '/leads', '/kyc'].includes(pathname) ||
  /^\/(deals|invoices)(?:\/|$)/.test(pathname) ||
  /^\/(inventory-edit|requirement-edit|team-invite|schedule-visit|owner-property-edit|edit-profile|customer-requirements\/new|agreements\/new|invoices\/new|whatsapp-broadcast|capture|listing-scanner)(?:\/|$)/.test(
    pathname,
  ) ||
  /^\/team-member\/[^/]+\/permissions$/.test(pathname);
