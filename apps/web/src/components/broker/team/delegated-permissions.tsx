'use client';
import { LoadingArtwork } from '@/components/ui/request-loader';
import { roleModulePermissions, delegatedGrant } from '@brokeriq/shared';
import { useConfig, useConfigStatus } from '@/lib/config';

export function DelegatedPermissions({ value, onChange, role = 'SUB_BROKER_ADMIN' }: { value: string[]; onChange: (value: string[]) => void; role?: string }) {
  const { modules } = useConfig();
  const { loaded } = useConfigStatus();
  if (!loaded) return <LoadingArtwork className="h-16" label="Loading available permissions…" />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Choose individual actions. Unchecked actions remain restricted.</p>
      {roleModulePermissions(modules, role).map((module) => (
        <fieldset key={module.key} className="min-w-0 rounded-xl border border-line p-3">
          <legend className="max-w-full break-words px-1 text-sm font-semibold">{module.name}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {module.actions.map((action) => {
              const grant = delegatedGrant(module.key, action);
              return (
                <label key={grant} className="flex min-w-0 items-start gap-2 text-sm capitalize">
                  <input
                    type="checkbox"
                    className="mt-1 shrink-0"
                    checked={value.includes(grant)}
                    onChange={(e) => onChange(e.target.checked ? [...value, grant] : value.filter((item) => item !== grant))}
                  />
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                    {action === 'confirm_availability'
                      ? 'Confirm availability / edit assigned properties'
                      : action === 'verify_token_payment'
                        ? 'Verify token payments'
                        : action === 'approve_details'
                          ? 'Approve property details access'
                          : action.replace('_', ' ')}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
