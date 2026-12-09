import { useRef, useState } from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import { ClipboardCheck, Copy, Mail, MailCheck, Pencil, RefreshCw, Search, Share2, Trash2 } from 'lucide-react-native';
import { formatUiDateTime, type BrokerFirmInvite, type BrokerFirmInviteList } from '@brokeriq/shared';
import { api, assertAccountContext, captureAccountContext } from '@/lib/api';
import { tr, useT } from '@/lib/i18n';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { useFormDraft } from '@/lib/use-form-draft';
import { FormDraftNotice } from '@/components/form-draft-notice';
import { NativeCard } from '@/launch/screen';
import { Button, Chip, Empty, ErrorView, IconBtn, Input, Row, Sheet, Txt } from '@/ui';
import { ScrollView } from 'react-native';

const statusLabels = { ACTIVE: 'Active', EXPIRED: 'Expired', REVOKED: 'Revoked', EXHAUSTED: 'Used up' } as const;
const deliveryLabels = {
  NOT_SENT: 'Email not sent',
  SENDING: 'Sending email…',
  ACCEPTED: 'Email accepted',
  FAILED: 'Email failed',
  UNCERTAIN: 'Email needs review',
} as const;
const invitationActionStyle = {
  width: undefined,
  height: undefined,
  minWidth: 48,
  minHeight: 48,
  flex: 1,
  gap: 2,
  paddingVertical: 4,
  borderRadius: 8,
  borderWidth: 0,
  elevation: 0,
  shadowOpacity: 0,
  backgroundColor: 'transparent',
} as const;
function localDateTime(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}T${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

export function BrokerFirmInvitations({
  data,
  onEdit,
  onChanged,
  canEdit,
  canSend,
  canRevoke,
  showSummary = true,
}: {
  data: BrokerFirmInviteList;
  onEdit: (item: BrokerFirmInvite) => void;
  onChanged: () => Promise<unknown>;
  canEdit: boolean;
  canSend: boolean;
  canRevoke: boolean;
  showSummary?: boolean;
}) {
  const { c } = useTheme();
  const t = useT();
  const [filter, setFilter] = useState<'' | BrokerFirmInvite['status']>('');
  const [search, setSearch] = useState('');
  const [review, setReview] = useState<{ kind: 'email' | 'revoke' | 'delivery'; item: BrokerFirmInvite } | null>(null);
  const [deliveryOutcome, setDeliveryOutcome] = useState<'ACCEPTED' | 'FAILED'>('ACCEPTED');
  const [deliveryReason, setDeliveryReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const fence = useRef(false);
  const owner = useRef(captureAccountContext()).current;
  const sendKeys = useRef(new Map<string, string>());
  const visible = data.items.filter(
    (item) =>
      (!filter || item.status === filter) &&
      `${item.email ?? ''} ${item.code} ${item.note ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const copy = async (link: string) => {
    try {
      await Clipboard.setStringAsync(link);
      toast.success(tr('Invite link copied'));
    } catch {
      toast.error(tr('Could not copy the invite link. Try Share instead.'));
    }
  };
  const share = async (link: string) => {
    try {
      await Share.share({ message: `${t('Join me on BrokerIQ to manage your property work.')} ${link}` });
    } catch (error) {
      showError(error);
    }
  };
  const request = async () => {
    if (!review || fence.current) return;
    if (review.kind === 'email' && (!review.item.email || review.item.status !== 'ACTIVE' || ['SENDING', 'UNCERTAIN'].includes(review.item.delivery.status)))
      return;
    fence.current = true;
    setBusy(true);
    setFailure(null);
    try {
      assertAccountContext(owner);
      if (review.kind === 'email') {
        let key = sendKeys.current.get(review.item.id);
        if (!key) {
          key = Crypto.randomUUID();
          sendKeys.current.set(review.item.id, key);
        }
        const result = await api<BrokerFirmInvite>(`/broker/invites/${review.item.id}/send`, {
          method: 'POST',
          body: { idempotencyKey: key },
          ownerContext: owner,
        });
        assertAccountContext(owner);
        if (['ACCEPTED', 'FAILED'].includes(result.delivery.status)) sendKeys.current.delete(review.item.id);
        if (result.delivery.status === 'ACCEPTED') toast.success(tr('Email accepted by the provider. Receipt is not confirmed.'));
        else
          toast.info(
            tr(
              result.delivery.status === 'FAILED'
                ? 'Email was not accepted. Review the status before retrying.'
                : 'Email status is uncertain. Check provider history before sending again.',
            ),
          );
      } else if (review.kind === 'delivery') {
        if (deliveryReason.trim().length < 10) return;
        await api(`/broker/invites/${review.item.id}/delivery-review`, {
          method: 'POST',
          body: { deliveryId: review.item.delivery.id, outcome: deliveryOutcome, reason: deliveryReason.trim() },
          ownerContext: owner,
        });
        assertAccountContext(owner);
        sendKeys.current.delete(review.item.id);
        toast.success(tr('Email status reviewed'));
      } else {
        await api(`/broker/invites/${review.item.id}`, { method: 'DELETE', ownerContext: owner });
        assertAccountContext(owner);
        toast.success(tr('Invitation revoked'));
      }
      setReview(null);
      await onChanged();
    } catch (error) {
      setFailure(error);
      void onChanged();
    } finally {
      fence.current = false;
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      <Input
        placeholder="Find an invitation"
        accessibilityLabel={t('Find an invitation')}
        value={search}
        onChangeText={setSearch}
        icon={<Search size={18} color={c.muted} />}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
        <Chip label="All" style={{ paddingHorizontal: 8 }} textStyle={{ fontSize: 12 }} active={!filter} onPress={() => setFilter('')} />
        {(Object.keys(statusLabels) as BrokerFirmInvite['status'][]).map((status) => (
          <Chip
            key={status}
            style={{ paddingHorizontal: 8 }}
            textStyle={{ fontSize: 12 }}
            label={statusLabels[status]}
            active={filter === status}
            onPress={() => setFilter(status)}
          />
        ))}
      </ScrollView>
      {(showSummary || !!filter || !!search) && <Txt v="caption" color="muted">{`Invitations: ${visible.length} · Joined: ${data.summary.joined}`}</Txt>}
      {!visible.length ? (
        <Empty
          title={data.items.length ? 'No matching invitations' : 'No invitations yet'}
          text={data.items.length ? 'Try another search or status.' : 'Use the plus button to create a firm invitation.'}
        />
      ) : (
        visible.map((item) => (
          <NativeCard key={item.id} style={{ padding: 10, gap: 1 }}>
            <Row gap={8} style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt v="bodyStrong" translate={false} accessibilityLabel={item.email || item.code} style={{ writingDirection: 'ltr', textAlign: 'left' }}>
                  {item.email || item.code}
                </Txt>
                {!!item.email && (
                  <Txt v="caption" color="muted" translate={false} style={{ writingDirection: 'ltr', textAlign: 'left' }}>
                    {item.code}
                  </Txt>
                )}
              </View>
              <View style={{ maxWidth: '36%', flexShrink: 1, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: c.surface2 }}>
                <Txt v="caption" color={item.status === 'ACTIVE' ? 'success' : item.status === 'REVOKED' ? 'danger' : 'muted'}>
                  {statusLabels[item.status]}
                </Txt>
              </View>
            </Row>
            {!!item.note && (
              <Txt v="caption" color="muted" translate={false}>
                {item.note}
              </Txt>
            )}
            <Row wrap gap={8}>
              <Txt v="caption" color="muted">{`Used ${item.uses}/${item.maxUses}`}</Txt>
              <Txt v="caption" color="muted">
                {item.expiresAt ? `${t('Expires')} ${formatUiDateTime(item.expiresAt)}` : t('No expiry')}
              </Txt>
            </Row>
            <Row gap={6}>
              {item.delivery.status === 'ACCEPTED' ? <MailCheck size={13} color={c.success} /> : <Mail size={13} color={c.muted} />}
              <Txt v="caption" color={item.delivery.status === 'FAILED' || item.delivery.status === 'UNCERTAIN' ? 'danger' : 'muted'}>
                {deliveryLabels[item.delivery.status]}
              </Txt>
            </Row>
            <Row gap={0} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 4, marginTop: 6 }}>
              <IconBtn style={invitationActionStyle} accessibilityLabel={t('Copy invitation link')} onPress={() => void copy(item.link)}>
                <Copy size={18} color={c.brand} />
                <Txt v="caption" color="muted" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>
                  Copy
                </Txt>
              </IconBtn>
              <IconBtn style={invitationActionStyle} accessibilityLabel={t('Share invitation link')} onPress={() => void share(item.link)}>
                <Share2 size={18} color={c.brand} />
                <Txt v="caption" color="muted" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>
                  Share
                </Txt>
              </IconBtn>
              {canEdit && (
                <IconBtn style={invitationActionStyle} accessibilityLabel={t('Edit invitation')} disabled={busy} onPress={() => onEdit(item)}>
                  <Pencil size={18} color={c.brand} />
                  <Txt v="caption" color="muted" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>
                    Edit
                  </Txt>
                </IconBtn>
              )}
              {canSend && !['SENDING', 'UNCERTAIN'].includes(item.delivery.status) && (
                <IconBtn
                  style={invitationActionStyle}
                  accessibilityLabel={t(item.delivery.status === 'ACCEPTED' ? 'Resend invitation email' : 'Send invitation email')}
                  disabled={busy || !item.email || item.status !== 'ACTIVE' || ['SENDING', 'UNCERTAIN'].includes(item.delivery.status)}
                  onPress={() => {
                    setFailure(null);
                    setReview({ kind: 'email', item });
                  }}
                >
                  <Mail size={18} color={c.brand} />
                  <Txt v="caption" color="muted" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>
                    Email
                  </Txt>
                </IconBtn>
              )}
              {canSend && ['SENDING', 'UNCERTAIN'].includes(item.delivery.status) && (
                <IconBtn
                  style={invitationActionStyle}
                  accessibilityLabel={t('Review email status')}
                  disabled={
                    busy ||
                    !item.delivery.id ||
                    (item.delivery.status === 'SENDING' && (!item.delivery.requestedAt || Date.now() - new Date(item.delivery.requestedAt).getTime() < 300000))
                  }
                  onPress={() => {
                    setFailure(null);
                    setDeliveryReason('');
                    setDeliveryOutcome('ACCEPTED');
                    setReview({ kind: 'delivery', item });
                  }}
                >
                  <ClipboardCheck size={18} color={c.brand} />
                  <Txt v="caption" color="muted" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>
                    Review
                  </Txt>
                </IconBtn>
              )}
              {canRevoke && (
                <IconBtn
                  style={invitationActionStyle}
                  accessibilityLabel={t('Revoke invitation')}
                  disabled={busy || item.status === 'REVOKED'}
                  onPress={() => {
                    setFailure(null);
                    setReview({ kind: 'revoke', item });
                  }}
                >
                  <Trash2 size={18} color={c.danger} />
                  <Txt v="caption" color="danger" style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>
                    Revoke
                  </Txt>
                </IconBtn>
              )}
            </Row>
            {!!item.joined.length && (
              <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8, gap: 4 }}>
                <Txt v="caption" color="muted">
                  Joined firms
                </Txt>
                {item.joined.map((firm) => (
                  <Txt key={firm.id} translate={false} v="small">
                    {firm.name}
                  </Txt>
                ))}
              </View>
            )}
            {['SENDING', 'UNCERTAIN'].includes(item.delivery.status) && (
              <Txt v="caption" color="muted">
                Check delivery history before sending again.
              </Txt>
            )}
          </NativeCard>
        ))
      )}
      <Sheet
        open={!!review}
        title={review?.kind === 'email' ? 'Send invitation email' : review?.kind === 'delivery' ? 'Review email status' : 'Revoke invitation?'}
        onClose={() => {
          if (!busy) {
            setReview(null);
            setFailure(null);
          }
        }}
        footer={
          <Row gap={8} wrap>
            <Button
              title="Cancel"
              size="sm"
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setReview(null);
                setFailure(null);
              }}
            />
            <Button
              title={review?.kind === 'email' ? 'Send email' : review?.kind === 'delivery' ? 'Record review' : 'Revoke'}
              size="sm"
              variant={review?.kind === 'revoke' ? 'danger' : 'primary'}
              loading={busy}
              disabled={busy || (review?.kind === 'delivery' && deliveryReason.trim().length < 10)}
              onPress={() => void request()}
            />
          </Row>
        }
      >
        {review && (
          <>
            <Txt translate={false} v="bodyStrong">
              {review.item.email || review.item.code}
            </Txt>
            <Txt>
              {review.kind === 'email'
                ? 'Send this invitation to the saved recipient. Email acceptance does not confirm receipt.'
                : review.kind === 'delivery'
                  ? 'Review records provider history. It does not send an email.'
                  : 'This link will stop accepting new firms. Already joined firms keep their workspaces.'}
            </Txt>
            {review.kind === 'delivery' && (
              <>
                <Row wrap gap={8}>
                  <Chip label="Accepted by provider" active={deliveryOutcome === 'ACCEPTED'} onPress={() => setDeliveryOutcome('ACCEPTED')} />
                  <Chip label="Not accepted" active={deliveryOutcome === 'FAILED'} onPress={() => setDeliveryOutcome('FAILED')} />
                </Row>
                <Input
                  label="Review reason"
                  value={deliveryReason}
                  onChangeText={setDeliveryReason}
                  multiline
                  maxLength={500}
                  editable={!busy}
                  hint="Check provider history and explain the outcome (at least 10 characters)."
                />
              </>
            )}
          </>
        )}
        {!!failure && <ErrorView error={failure} />}
      </Sheet>
    </View>
  );
}

export function BrokerInviteEditor({ item, onClose, onSaved }: { item?: BrokerFirmInvite; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { c } = useTheme();
  const t = useT();
  const [form, setForm] = useState(() => ({
    email: item?.email ?? '',
    note: item?.note ?? '',
    maxUses: String(item?.maxUses ?? 1),
    expiresAt: item ? (item.expiresAt ? localDateTime(new Date(item.expiresAt)) : '') : localDateTime(new Date(Date.now() + 7 * 86400_000)),
    idempotencyKey: Crypto.randomUUID(),
  }));
  const baseline = useRef(form).current;
  const owner = useRef(captureAccountContext()).current;
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const gate = useRef(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  const draft = useFormDraft(`firm-invite:${item?.id ?? 'new'}`, form, dirty, item?.updatedAt ?? null, setForm);
  const expiry = form.expiresAt ? new Date(form.expiresAt) : null;
  const expiryChanged = !item || form.expiresAt !== (item.expiresAt ? localDateTime(new Date(item.expiresAt)) : '');
  const validExpiry =
    !expiryChanged || !expiry || (Number.isFinite(expiry.getTime()) && localDateTime(expiry) === form.expiresAt && expiry.getTime() > Date.now());
  const validUses = /^\d+$/.test(form.maxUses) && Number(form.maxUses) >= Math.max(1, item?.uses ?? 0) && Number(form.maxUses) <= 10000;
  const validEmail = !form.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const valid = validUses && validExpiry && validEmail && !draft.savedDraft && draft.ready && !draft.error;
  const close = () => {
    if (!busy && !saved) onClose();
  };
  const save = async () => {
    if (gate.current || !valid || saved) return;
    gate.current = true;
    setBusy(true);
    setFailure(null);
    try {
      assertAccountContext(owner);
      const body = {
        note: form.note.trim() || null,
        maxUses: Number(form.maxUses),
        ...(expiryChanged ? { expiresAt: expiry?.toISOString() ?? null } : {}),
        ...(item ? { expectedUpdatedAt: item.updatedAt } : { email: form.email.trim() || null, idempotencyKey: form.idempotencyKey }),
      };
      await api(`/broker/invites${item ? `/${item.id}` : ''}`, { method: item ? 'PATCH' : 'POST', body, ownerContext: owner });
      assertAccountContext(owner);
      setSaved(true);
      void draft.clear().catch(showError);
      toast.success(tr(item ? 'Invitation updated' : 'Invitation created'));
      await onSaved();
    } catch (error) {
      setFailure(error);
    } finally {
      gate.current = false;
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      title={item ? 'Edit invitation' : 'New invitation'}
      icon={<Mail size={20} color={c.brand} />}
      onClose={close}
      footer={
        <Row gap={8} wrap>
          <Button title="Close" size="sm" variant="secondary" onPress={close} disabled={busy || saved} />
          <Button
            title={item ? 'Save changes' : 'Create invitation'}
            size="sm"
            icon={<RefreshCw size={16} color="#fff" />}
            disabled={!valid || busy || saved}
            loading={busy}
            onPress={() => void save()}
          />
        </Row>
      }
    >
      <FormDraftNotice
        draft={draft}
        details={
          <>
            <Txt translate={false}>{draft.savedDraft?.value.email}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.note}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.maxUses}</Txt>
            <Txt translate={false}>{draft.savedDraft?.value.expiresAt}</Txt>
          </>
        }
      />
      <Txt v="caption" color="muted">
        Business trial · 30 days. Existing custom grants stay unchanged.
      </Txt>
      <Input
        label="Recipient email (optional)"
        value={form.email}
        editable={!item && !busy && !saved}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={254}
        onChangeText={(email) => setForm((old) => ({ ...old, email }))}
        error={!validEmail ? t('Enter a valid email address.') : undefined}
        hint={item ? 'Recipient stays fixed for this invitation.' : 'Leave blank to create a shareable link.'}
      />
      <Input
        label="Note (optional)"
        value={form.note}
        editable={!busy && !saved}
        maxLength={200}
        onChangeText={(note) => setForm((old) => ({ ...old, note }))}
      />
      <Input
        label="Usage limit"
        value={form.maxUses}
        keyboardType="number-pad"
        editable={!busy && !saved}
        maxLength={5}
        onChangeText={(maxUses) => setForm((old) => ({ ...old, maxUses }))}
        error={!validUses ? t('Use a whole number from 1 to 10,000, at least the current usage.') : undefined}
      />
      <Input
        label="Expiry"
        dateMode="datetime-local"
        value={form.expiresAt}
        editable={!busy && !saved}
        onChangeText={(expiresAt) => setForm((old) => ({ ...old, expiresAt }))}
      />
      {!validExpiry && (
        <Txt color="danger" v="caption">
          Choose a valid future expiry.
        </Txt>
      )}
      <Txt v="caption" color="muted">
        Times use this device's time zone.
      </Txt>
      <Txt v="caption" color="muted">
        Closing keeps a private draft on this device. Nothing is sent until you confirm.
      </Txt>
      {!!failure && <ErrorView error={failure} />}
    </Sheet>
  );
}
