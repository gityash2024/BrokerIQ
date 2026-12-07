'use client';
import { formatUiDateTime, languageOf, type InventorySectorAccessScope } from '@brokeriq/shared';
import { Users } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { ApiErrorState } from '@/components/ui/api-error';
import { useSectorDelegation } from '@/lib/use-sector-delegation';
import { useI18n } from '@/lib/i18n';

export function SectorDelegation({ sector, scope = 'SECTOR' }: { sector: string; scope?: InventorySectorAccessScope }) {
  const s = useSectorDelegation(sector, scope);
  const { t, lang } = useI18n();
  const selectionHint = useId();
  if (!s.allowed) return null;
  const active = s.delegations.data?.filter((row) => !row.revokedAt && Date.parse(row.expiresAt) > Date.now()) ?? [];
  return (
    <>
      <Button
        className="min-h-11"
        size="sm"
        variant="secondary"
        onClick={() => s.setOpen(true)}
        data-no-i18n
        aria-label={t('Delegate {n}').replace('{n}', () => sector)}
      >
        <Users className="size-4" aria-hidden="true" />
        {t('Delegate sector')}
      </Button>
      <Dialog
        dir={lang ? languageOf(lang).dir : undefined}
        open={s.open}
        onOpenChange={(open) => (open ? s.setOpen(true) : s.close())}
        title={s.review ? 'Review sector access' : 'Delegate sector'}
        description={<span data-no-i18n>{sector}</span>}
        footer={
          s.review ? (
            <>
              <Button className="min-h-11" variant="secondary" disabled={s.grant.isPending} onClick={() => s.setReview(null)}>
                Back to selection
              </Button>
              <Button className="min-h-11" loading={s.grant.isPending} onClick={() => s.grant.mutate(s.review!.input)}>
                Confirm sector access
              </Button>
            </>
          ) : (
            <Button
              className="min-h-11"
              disabled={!s.valid || !s.selected.length || !s.preview.data?.inventoryCount || s.preview.isFetching}
              loading={s.reviewing}
              onClick={() => void s.prepareReview()}
            >
              Review access
            </Button>
          )
        }
      >
        {s.review ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
              <dt>Properties</dt>
              <dd>{s.review.preview.inventoryCount}</dd>
              <dt>Scope</dt>
              <dd>{scope === 'SURVEY_PENDING' ? 'Current Pending survey properties only' : 'Current sector properties'}</dd>
              <dt>Access</dt>
              <dd data-no-i18n>
                {t('Full access')} · {t(s.review.input.editAllowed ? 'Detail updates allowed' : 'View only')}
              </dd>
              <dt>Duration</dt>
              <dd data-no-i18n>{t(`${s.review.input.durationHours} hours`)}</dd>
              <dt>Expiry</dt>
              <dd>{formatUiDateTime(new Date(s.review.preview.expiresAt), { hour: '2-digit', minute: '2-digit' })}</dd>
              <dt data-no-i18n>{t(`Agents (${s.review.names.length})`)}</dt>
              <dd className="break-words" data-no-i18n>
                {s.review.names.join(', ')}
              </dd>
            </dl>
            <p className="text-sm text-muted">
              Expiry is fixed at review using server time. Confirm within five minutes. Future properties are excluded. Assignments, status and export
              permissions stay separate.
            </p>
            {s.grant.error && (
              <ApiErrorState
                error={s.grant.error}
                onRetry={() => {
                  s.grant.reset();
                  s.setReview(null);
                }}
              />
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm">
              {scope === 'SURVEY_PENDING'
                ? 'Share the current Pending properties in this sector with selected agents.'
                : 'Share the current properties in this sector with selected agents.'}{' '}
              Full access expires automatically.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Duration">
                <Input
                  type="number"
                  min={1}
                  max={s.unit === 'days' ? 7 : 168}
                  step={1}
                  value={s.amount}
                  onChange={(e) => s.setAmount(e.target.value)}
                  className="min-h-11 w-28"
                />
              </Field>
              <Field label="Duration unit">
                <Select
                  className="min-h-11"
                  value={s.unit}
                  onChange={(e) => {
                    s.setUnit(e.target.value as 'hours' | 'days');
                    s.setAmount(e.target.value === 'days' ? '1' : '12');
                  }}
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </Select>
              </Field>
            </div>
            {!s.valid && (
              <p role="alert" className="text-sm">
                Choose 1–168 hours or 1–7 days.
              </p>
            )}
            <p className="text-sm font-medium">Full access</p>
            {s.canEdit && (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={s.editAllowed} onChange={(e) => s.setEditAllowed(e.target.checked)} />
                Allow property detail updates
              </label>
            )}
            {s.preview.error ? (
              <ApiErrorState error={s.preview.error} onRetry={() => s.preview.refetch()} />
            ) : s.preview.isFetching ? (
              <p role="status">Loading sector preview…</p>
            ) : (
              s.preview.data && (
                <>
                  <p className="text-sm" data-no-i18n>
                    {t(`${s.preview.data.inventoryCount} properties`)}
                  </p>
                  <p id={selectionHint} className="text-sm text-muted" role="status">
                    <span data-no-i18n>{t(`Selected agents: ${s.selected.length} / ${s.selectionLimit}`)}</span>
                  </p>
                  {s.selected.length >= s.selectionLimit && <p className="mb-2 text-sm">Agent limit reached. Deselect an agent to choose another.</p>}
                  <fieldset className="max-h-60 overflow-y-auto" aria-describedby={selectionHint}>
                    <legend className="mb-2 text-sm font-medium">Select agents</legend>
                    {s.preview.data.agents.map((agent) => (
                      <label key={agent.id} className="flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={s.selected.includes(agent.id)}
                          disabled={s.selected.length >= s.selectionLimit && !s.selected.includes(agent.id)}
                          aria-describedby={selectionHint}
                          onChange={() => s.toggle(agent.id)}
                        />
                        <span data-no-i18n>{agent.name}</span>
                      </label>
                    ))}
                    {!s.preview.data.agents.length && <p className="text-sm text-muted">No eligible agents.</p>}
                  </fieldset>
                </>
              )
            )}
            <section className="space-y-3 border-t border-line pt-4" aria-label="Active sector access">
              <h3 className="font-semibold">Active sector access</h3>
              {s.delegations.error ? (
                <ApiErrorState error={s.delegations.error} onRetry={() => s.delegations.refetch()} />
              ) : s.delegations.isLoading ? (
                <p role="status">Loading access…</p>
              ) : !active.length ? (
                <p className="text-sm text-muted">No active sector access.</p>
              ) : (
                active.map((row) => (
                  <div key={row.id} className="space-y-2 border-b border-line pb-3 text-sm">
                    <p className="font-medium">
                      <span data-no-i18n>
                        {row.agent.name} · {t(`${row._count.items} properties`)}
                      </span>
                    </p>
                    <p data-no-i18n>
                      {t('Full access')} · {formatUiDateTime(new Date(row.expiresAt), { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        className="min-h-11"
                        size="sm"
                        variant="secondary"
                        disabled={!s.valid || s.change.isPending}
                        onClick={() => s.change.mutate({ row, action: 'extend' })}
                      >
                        Extend from now
                      </Button>
                      <Button
                        className="min-h-11"
                        size="sm"
                        variant="secondary"
                        disabled={s.change.isPending}
                        onClick={() => s.change.mutate({ row, action: 'revoke' })}
                      >
                        Revoke access
                      </Button>
                    </div>
                  </div>
                ))
              )}
              <p className="text-xs text-muted">Extension uses the duration above and must end later than the current expiry.</p>
              {s.change.error && <ApiErrorState error={s.change.error} onRetry={() => s.delegations.refetch()} />}
            </section>
          </div>
        )}
      </Dialog>
    </>
  );
}
