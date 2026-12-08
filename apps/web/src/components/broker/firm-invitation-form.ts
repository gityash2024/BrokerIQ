import {
  adminBrokerFirmInviteInputSchema,
  adminBrokerFirmInviteUpdateSchema,
  brokerFirmInviteInputSchema,
  brokerFirmInviteUpdateSchema,
  type BrokerFirmInvite,
} from '@brokeriq/shared';

export type InvitationEditor = {
  id?: string;
  original?: BrokerFirmInvite;
  idempotencyKey: string;
  code: string;
  email: string;
  note: string;
  maxUses: string;
  expiresAt: string;
  isActive: boolean;
  planCode: string;
  duration: string;
  durationUnit: 'days' | 'months';
};
export const invitationLocalDateTime = (value: string | Date) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
};
export function invitationEditor(item?: BrokerFirmInvite, now = Date.now(), idempotencyKey = crypto.randomUUID()): InvitationEditor {
  return {
    id: item?.id,
    original: item,
    idempotencyKey,
    code: item?.code ?? '',
    email: item?.email ?? '',
    note: item?.note ?? '',
    maxUses: String(item?.maxUses ?? 1),
    expiresAt: item ? (item.expiresAt ? invitationLocalDateTime(item.expiresAt) : '') : invitationLocalDateTime(new Date(now + 7 * 86400_000)),
    isActive: item?.isActive ?? true,
    planCode: item?.grant.planCode ?? (item ? '' : 'BUSINESS'),
    duration: String(item?.grant.days ?? item?.grant.months ?? 30),
    durationUnit: item ? (item.grant.days != null ? 'days' : 'months') : 'days',
  };
}
export function invitationEditorBody(editor: InvitationEditor, admin: boolean, now = Date.now()): Record<string, unknown> {
  const old = editor.original,
    limit = Number(editor.maxUses),
    duration = Number(editor.duration);
  if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw new Error('Enter a usage limit from 1 to 10,000.');
  if (old && limit < old.uses) throw new Error('The usage limit cannot be lower than uses already recorded.');
  const expiryChanged = !old || editor.expiresAt !== (old.expiresAt ? invitationLocalDateTime(old.expiresAt) : '');
  const expiry = editor.expiresAt ? new Date(editor.expiresAt) : null;
  if (expiryChanged && expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= now)) throw new Error('Choose a future expiry date and time.');
  const candidate: Record<string, unknown> = {
    note: editor.note.trim() || null,
    maxUses: limit,
    ...(!old || expiryChanged ? { expiresAt: expiry?.toISOString() ?? null } : {}),
    ...(old ? { isActive: editor.isActive, expectedUpdatedAt: old.updatedAt } : { email: editor.email.trim() || null, idempotencyKey: editor.idempotencyKey }),
  };
  if (admin) {
    const grantChanged =
      !old ||
      editor.planCode !== (old.grant.planCode ?? '') ||
      editor.durationUnit !== (old.grant.days != null ? 'days' : 'months') ||
      duration !== (old.grant.days ?? old.grant.months);
    candidate.email = editor.email.trim() || null;
    if (grantChanged) {
      if (!Number.isInteger(duration) || duration < (editor.durationUnit === 'days' ? 1 : 0) || duration > (editor.durationUnit === 'days' ? 1825 : 60))
        throw new Error('Enter a valid plan duration.');
      Object.assign(candidate, {
        grantPlanCode: editor.planCode || null,
        grantDays: editor.durationUnit === 'days' ? duration : null,
        grantMonths: editor.durationUnit === 'months' ? duration : 1,
      });
    }
    if (!old && editor.code.trim()) candidate.code = editor.code.trim().toUpperCase();
  }
  const schema = admin
    ? old
      ? adminBrokerFirmInviteUpdateSchema
      : adminBrokerFirmInviteInputSchema
    : old
      ? brokerFirmInviteUpdateSchema
      : brokerFirmInviteInputSchema;
  const result = schema.safeParse(candidate);
  if (!result.success) {
    if (result.error.issues.some((issue) => issue.path[0] === 'email')) throw new Error('Enter a valid recipient email.');
    throw new Error('Check the invitation fields and try again.');
  }
  return result.data;
}
