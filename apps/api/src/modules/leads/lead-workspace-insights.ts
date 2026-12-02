import { LEAD_STAGE_LABELS } from '@brokeriq/shared';

/** A factual summary of current CRM fields, not a fabricated model answer. Never overwrites stored AI analysis. */
export function leadWorkspaceInsights(lead: {
  name: string;
  stage: string;
  score: number;
  temperature: string | null;
  optedOutAt?: Date | null;
  nextFollowUpAt?: Date | null;
  requirement?: { purpose?: string | null; bedrooms?: number[]; minBudget?: number | null; maxBudget?: number | null } | null;
  activities: unknown[];
  visits: unknown[];
}) {
  const stage = LEAD_STAGE_LABELS[lead.stage as keyof typeof LEAD_STAGE_LABELS] ?? lead.stage;
  const requirement = lead.requirement;
  const facts = [
    `Stage: ${stage}`,
    requirement?.purpose && `Requirement: ${requirement.purpose}`,
    requirement?.bedrooms?.length && `BHK: ${requirement.bedrooms.join(', ')}`,
    requirement?.minBudget != null && `Budget from: ₹${requirement.minBudget.toLocaleString('en-IN')}`,
    requirement?.maxBudget != null && `Budget up to: ₹${requirement.maxBudget.toLocaleString('en-IN')}`,
    `Recent activities loaded: ${lead.activities.length} · Site visits: ${lead.visits.length}`,
  ].filter(Boolean);
  const closed = lead.stage === 'WON' || lead.stage === 'LOST';
  return {
    mode: 'workspace' as const,
    summary: facts.join('\n'),
    score: Math.max(0, Math.min(100, Number(lead.score) || 0)),
    temperature: lead.temperature,
    nextAction: lead.optedOutAt
      ? 'इस lead ने messages बंद किए हैं। नया outreach न करें।'
      : closed
        ? 'Lead बंद है। आगे काम करने से पहले timeline और stage की समीक्षा करें।'
        : lead.nextFollowUpAt
          ? `अगला follow-up: ${lead.nextFollowUpAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST`
          : 'Timeline और requirement की समीक्षा करके अगला follow-up तय करें।',
    suggestedReply: lead.optedOutAt || closed ? '' : 'नमस्ते, आपकी property requirement में कोई बदलाव है? कृपया अपना पसंदीदा sector और budget confirm कर दें।',
  };
}
