/** Cumulative approved launch tiers. Custom legacy plans keep their existing access. */
export const BILLING_PLAN_TIERS = ['FREE', 'STARTER', 'PRO', 'BUSINESS'] as const;
export type BillingPlanTier = (typeof BILLING_PLAN_TIERS)[number];

export const MODULE_MINIMUM_PLAN: Readonly<Record<string, BillingPlanTier>> = {
  deals: 'STARTER',
  owners: 'STARTER',
  visit_tokens: 'STARTER',
  rent_agreement: 'STARTER',
  move_in_services: 'STARTER',
  photo_branding: 'STARTER',
  visiting_card: 'STARTER',
  comparison_pdf: 'STARTER',
  owner_reports: 'STARTER',
  rent_tracker: 'STARTER',
  inspections: 'STARTER',
  agreement_esign: 'STARTER',
  video_visits: 'STARTER',
  campaigns: 'PRO',
  social_autopost: 'PRO',
  whatsapp_bot: 'PRO',
  reports: 'PRO',
  broker_reports: 'PRO',
  sale_listings: 'PRO',
  cobroking: 'BUSINESS',
};

export function minimumPlanForModule(moduleKey: string): BillingPlanTier {
  return MODULE_MINIMUM_PLAN[moduleKey] ?? 'FREE';
}

/** Role/entity/module-state authorization still applies independently of the plan. */
export function planIncludesModule(planCode: string, moduleKey: string): boolean {
  const code = (planCode.trim() || 'FREE').toUpperCase();
  const tier = BILLING_PLAN_TIERS.indexOf(code as BillingPlanTier);
  if (tier < 0) return true;
  return tier >= BILLING_PLAN_TIERS.indexOf(minimumPlanForModule(moduleKey));
}
