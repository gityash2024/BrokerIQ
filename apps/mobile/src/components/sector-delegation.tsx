import { View } from 'react-native';
import { formatUiDateTime, type InventorySectorAccessScope } from '@brokeriq/shared';
import { Button, Chip, ErrorView, Input, Row, Sheet, Txt } from '@/ui';
import { useSectorDelegation } from '@/lib/use-sector-delegation';
import { useT } from '@/lib/i18n';
import { UsersRound } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { PropertyQuickAction } from './property-quick-action';

export function SectorDelegation({ sector, scope = 'SECTOR', compact = false }: { sector: string; scope?: InventorySectorAccessScope; compact?: boolean }) {
  const { c } = useTheme();
  const s = useSectorDelegation(sector, scope);
  const t = useT();
  if (!s.allowed) return null;
  const active = s.delegations.data?.filter((row) => !row.revokedAt && Date.parse(row.expiresAt) > Date.now()) ?? [];
  return (
    <>
      {compact ? (
        <PropertyQuickAction
          label="Delegate sector"
          accessibilityLabel={t('Delegate {n}').replace('{n}', () => sector)}
          icon={<UsersRound size={18} color={c.brand} />}
          onPress={() => s.setOpen(true)}
        />
      ) : (
        <Button
          style={{ minHeight: 48 }}
          translate={false}
          title={t('Delegate sector')}
          accessibilityLabel={t('Delegate {n}').replace('{n}', () => sector)}
          size="sm"
          variant="secondary"
          onPress={() => s.setOpen(true)}
        />
      )}
      <Sheet
        open={s.open}
        onClose={s.close}
        title={s.review ? 'Review sector access' : 'Delegate sector'}
        footer={
          <View style={{ gap: 8 }}>
            {s.review ? (
              <>
                <Button
                  style={{ minHeight: 48 }}
                  title="Back to selection"
                  variant="secondary"
                  disabled={s.grant.isPending}
                  onPress={() => s.setReview(null)}
                />
                <Button style={{ minHeight: 48 }} title="Confirm sector access" loading={s.grant.isPending} onPress={() => s.grant.mutate(s.review!.input)} />
              </>
            ) : (
              <Button
                style={{ minHeight: 48 }}
                title="Review access"
                disabled={!s.valid || !s.selected.length || !s.preview.data?.inventoryCount || s.preview.isFetching}
                loading={s.reviewing}
                onPress={() => void s.prepareReview()}
              />
            )}
          </View>
        }
      >
        <View style={{ gap: 16 }}>
          <Txt v="h3" translate={false}>
            {sector}
          </Txt>
          {s.review ? (
            <>
              <Txt>{scope === 'SURVEY_PENDING' ? 'Current Pending survey properties only' : 'Current sector properties'}</Txt>
              <Txt>{s.review.preview.inventoryCount} properties</Txt>
              <Txt translate={false}>
                {t('Full access')} · {t(s.review.input.editAllowed ? 'Detail updates allowed' : 'View only')}
              </Txt>
              <Txt>{s.review.input.durationHours} hours</Txt>
              <Txt>Expiry: {formatUiDateTime(new Date(s.review.preview.expiresAt), { hour: '2-digit', minute: '2-digit' })}</Txt>
              <Txt v="bodyStrong">Selected agents ({s.review.names.length})</Txt>
              <Txt translate={false}>{s.review.names.join(', ')}</Txt>
              <Txt v="caption" color="muted">
                Expiry is fixed at review using server time. Confirm within five minutes. Future properties are excluded. Assignments, status and export
                permissions stay separate.
              </Txt>
              {s.grant.error && (
                <ErrorView
                  error={s.grant.error}
                  onRetry={() => {
                    s.grant.reset();
                    s.setReview(null);
                  }}
                />
              )}
            </>
          ) : (
            <>
              <Txt>
                {scope === 'SURVEY_PENDING'
                  ? 'Share the current Pending properties in this sector with selected agents.'
                  : 'Share the current properties in this sector with selected agents.'}{' '}
                Full access expires automatically.
              </Txt>
              <Row>
                <Chip
                  style={{ minHeight: 48 }}
                  label="Hours"
                  active={s.unit === 'hours'}
                  onPress={() => {
                    s.setUnit('hours');
                    s.setAmount('12');
                  }}
                />
                <Chip
                  style={{ minHeight: 48 }}
                  label="Days"
                  active={s.unit === 'days'}
                  onPress={() => {
                    s.setUnit('days');
                    s.setAmount('1');
                  }}
                />
              </Row>
              <Input
                style={{ minHeight: 48 }}
                label={s.unit === 'days' ? 'Duration (1–7 days)' : 'Duration (1–168 hours)'}
                keyboardType="number-pad"
                value={s.amount}
                onChangeText={s.setAmount}
              />
              {!s.valid && <Txt>Choose 1–168 hours or 1–7 days.</Txt>}
              <Txt v="bodyStrong">Full access</Txt>
              {s.canEdit && (
                <Chip style={{ minHeight: 48 }} label="Allow property detail updates" active={s.editAllowed} onPress={() => s.setEditAllowed(!s.editAllowed)} />
              )}
              {s.preview.error ? (
                <ErrorView error={s.preview.error} onRetry={() => s.preview.refetch()} />
              ) : s.preview.isFetching ? (
                <Txt>Loading sector preview…</Txt>
              ) : (
                s.preview.data && (
                  <>
                    <Txt>{s.preview.data.inventoryCount} properties</Txt>
                    <Txt v="bodyStrong">Select agents</Txt>
                    <Txt v="caption" color="muted">
                      Selected agents: {s.selected.length} / {s.selectionLimit}
                    </Txt>
                    {s.selected.length >= s.selectionLimit && <Txt>Agent limit reached. Deselect an agent to choose another.</Txt>}
                    <Row wrap>
                      {s.preview.data.agents.map((agent) => (
                        <Button
                          style={{ minHeight: 48, maxWidth: '100%' }}
                          key={agent.id}
                          title={agent.name}
                          translate={false}
                          variant={s.selected.includes(agent.id) ? 'primary' : 'secondary'}
                          accessibilityState={{ selected: s.selected.includes(agent.id) }}
                          disabled={s.selected.length >= s.selectionLimit && !s.selected.includes(agent.id)}
                          onPress={() => s.toggle(agent.id)}
                        />
                      ))}
                    </Row>
                    {!s.preview.data.agents.length && <Txt color="muted">No eligible agents.</Txt>}
                  </>
                )
              )}
              <Txt v="h3">Active sector access</Txt>
              {s.delegations.error ? (
                <ErrorView error={s.delegations.error} onRetry={() => s.delegations.refetch()} />
              ) : s.delegations.isLoading ? (
                <Txt>Loading access…</Txt>
              ) : !active.length ? (
                <Txt color="muted">No active sector access.</Txt>
              ) : (
                active.map((row) => (
                  <View key={row.id} style={{ gap: 8 }}>
                    <Txt v="bodyStrong" translate={false}>
                      {row.agent.name} · {t(`${row._count.items} properties`)}
                    </Txt>
                    <Txt translate={false}>
                      {t('Full access')} · {formatUiDateTime(new Date(row.expiresAt), { hour: '2-digit', minute: '2-digit' })}
                    </Txt>
                    <Row wrap>
                      <Button
                        title="Extend from now"
                        size="sm"
                        variant="secondary"
                        disabled={!s.valid || s.change.isPending}
                        onPress={() => s.change.mutate({ row, action: 'extend' })}
                      />
                      <Button
                        title="Revoke access"
                        size="sm"
                        variant="secondary"
                        disabled={s.change.isPending}
                        onPress={() => s.change.mutate({ row, action: 'revoke' })}
                      />
                    </Row>
                  </View>
                ))
              )}
              <Txt v="caption" color="muted">
                Extension uses the duration above and must end later than the current expiry.
              </Txt>
              {s.change.error && <ErrorView error={s.change.error} onRetry={() => s.delegations.refetch()} />}
            </>
          )}
        </View>
      </Sheet>
    </>
  );
}
