export * from './enums';
export * from './labels';
export * from './utils';
export * from './errors';
export * from './types';
export * from './api-types';
export * from './app-config';
export * from './broker-invitations';
export * from './schemas';
export * from './saved-searches';
export * from './integrations/registry';
export * from './privacy';
export * from './i18n/languages';
export * from './i18n/translate';
export * from './matching';
export * from './commute';
export * from './flatmates';
export * from './rent-agreements';
export * from './move-in-services';
export * from './visiting-card';
export * from './report-exports';
export * from './seo-slugs';
export * from './query-parser';
export * from './features';
export * from './modules';
export * from './workflow-ownership';
export * from './delegated-access';
export * from './inventory';
export * from './capture';
export * from './import-upload';

export * from './property-fields';

export * from './directory-map';
export * from './design';
export * from './publishing';
export * from './dashboard';

export * from './inventory-presentation';
export * from './directory-profile';
export * from './team';
export * from './time-logging';
export * from './visits';
export * from './map-directions';
export * from './sector-map-catalogue';
export * from './inventory-folders';
export * from './pdf-inventory';
export * from './organic';
export * from './workspace-navigation';
export * from './notification-links';
export * from './private-media';
export * from './release';
export * from './inbox-drafts';
export * from './inbox-query';
export * from './follow-ups';
export * from './admin-business';
export * from './request-activity';

export * from './lead-presentation';

export * from './message-links';
export * from './connect-survey';

/** A Connect suggestion becomes an editable draft in the existing CRM forms. */
export type ConnectActionDraft = { kind: 'FOLLOW_UP' | 'SITE_VISIT'; note: string; evidence: string; at?: string };

export function futureConnectDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return date.valueOf() > Date.now() ? date : null;
}

export * from './whatsapp-broadcast';
export * from './assistant-presentation';
export * from './inventory-overview';

export * from './property-share-batch';

export * from './prepare-share-drafts';

export * from './input-controls';

export * from './share-inventory-filters';
export * from './kyc-review';
export * from './kyc-workflow';
export * from './inbox-folders';
export * from './inventory-access';
export * from './lead-activity-context';
export * from './inbox-assist';
export * from './product-guidance';

export * from './inventory-half-edit';

export * from './property-gallery-token';

export * from './require-half-sharing';

export * from './invoice-payments';

export * from './deal-documents';

export * from './billing';

export * from './billing-entitlements';
export * from './analytics';

export * from './inventory-completeness';

export * from './notification-push';

export * from './owners-leases';
export * from './rent-receipts';

export * from './property-grades';

export * from './inventory-availability-access';

export * from './property-sharing-context';
export * from './inventory-client-links';
export * from './campaigns';
export * from './cobroking';
export * from './social-publishing';

export * from './visit-tokens';
export * from './locality-reviews';
export * from './sale-projects';
