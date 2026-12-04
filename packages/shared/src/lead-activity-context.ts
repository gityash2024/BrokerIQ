export type LeadActivityContext =
  | { kind: 'follow-ups' | 'visits'; recordId?: string }
  | { kind: 'assignment' | 'stage' };

/** Resolve an existing activity to its read/review context; this never changes a lead stage. */
export function leadActivityContext(activity: { type: string; meta?: unknown }): LeadActivityContext | null {
  const meta = activity.meta && typeof activity.meta === 'object' && !Array.isArray(activity.meta)
    ? activity.meta as Record<string, unknown>
    : {};
  const recordId = (key: string) => typeof meta[key] === 'string' && meta[key].length > 0 ? meta[key] : undefined;
  if (activity.type === 'FOLLOW_UP' || activity.type === 'STAGE_CHANGE' && meta.to === 'FOLLOW_UP')
    return { kind: 'follow-ups', ...(recordId('followUpId') ? { recordId: recordId('followUpId') } : {}) };
  if (activity.type === 'SITE_VISIT' || activity.type === 'STAGE_CHANGE' && meta.to === 'SITE_VISIT')
    return { kind: 'visits', ...(recordId('visitId') ? { recordId: recordId('visitId') } : {}) };
  if (activity.type === 'ASSIGNMENT') return { kind: 'assignment' };
  if (activity.type === 'STAGE_CHANGE') return { kind: 'stage' };
  return null;
}
