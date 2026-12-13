'use client';
import { useAuth } from '@/lib/auth';
import { canEditPropertyGrade, propertyGradeLabel } from '@brokeriq/shared';
import { useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/field';
import {
  PROPERTY_FIELDS,
  PROPERTY_AMENITIES,
  visiblePropertyFields,
  propertyTenantTypes,
  togglePropertyTenantType,
  type TenantType,
  type PropertyField,
} from '@brokeriq/shared';
const quickKeys = ['tenantTypes', 'foodPreference'];

function PropertyExtraField({ field: f, initial }: { field: PropertyField; initial: Record<string, any> }) {
  const { user } = useAuth();
  const [selected, setSelected] = useState(() => propertyTenantTypes(initial.details));
  const [touched, setTouched] = useState(false);
  if (f.key === 'propertyGrade' && user?.role === 'PROPERTY_OWNER') return null;
  if (f.key === 'propertyGrade' && !canEditPropertyGrade(user))
    return (
      <div className="text-xs text-muted">
        <span className="font-semibold">Property grade</span>
        <p className="mt-1">{propertyGradeLabel(initial.details) ?? 'Not recorded'} · Set by your firm administrator</p>
      </div>
    );
  if (f.kind === 'multi')
    return (
      <fieldset className="min-w-0 text-xs font-semibold text-muted">
        <legend>{f.label}</legend>
        <input type="hidden" name={`details.${f.key}`} value="" />
        <input type="hidden" name={`details.${f.key}.touched`} value={String(touched)} />
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {f.options!.map((option) => (
            <label key={option} className="inline-flex min-h-11 items-center gap-1.5">
              <input
                type="checkbox"
                name={`details.${f.key}`}
                value={option}
                checked={selected.includes(option as TenantType)}
                onChange={() => {
                  setTouched(true);
                  setSelected(togglePropertyTenantType(selected, option as TenantType));
                }}
              />
              {option.replace(/_/g, ' ')}
            </label>
          ))}
        </div>
      </fieldset>
    );
  return (
    <label key={f.key} className="text-xs font-semibold text-muted">
      {f.label}
      {f.options || f.kind === 'boolean' ? (
        <select
          name={`details.${f.key}`}
          defaultValue={
            f.key === 'propertyGrade' ? (propertyGradeLabel(initial.details) ?? '') : initial.details?.[f.key] == null ? '' : String(initial.details[f.key])
          }
          className="mt-1 block w-full rounded-lg border border-line bg-surface p-2.5"
        >
          <option value="">Not recorded</option>
          {(f.kind === 'boolean' ? ['true', 'false'] : f.options!).map((v) => (
            <option key={v} value={v}>
              {v === 'true' ? 'Yes' : v === 'false' ? 'No' : v.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      ) : (
        <Input
          aria-label={f.label}
          name={`details.${f.key}`}
          defaultValue={initial.details?.[f.key] ?? ''}
          type={f.kind === 'number' ? 'number' : f.key.endsWith('Date') || f.key === 'availableFrom' ? 'date' : 'text'}
          min={f.min}
          max={f.max}
          step={f.integer ? '1' : 'any'}
          className="mt-1 block w-full rounded-lg border border-line bg-surface p-2.5"
        />
      )}
    </label>
  );
}

export function PropertyExtras({
  initial,
  category,
  children,
  quickFields,
  fieldKeys,
  separatePossession = false,
  excludeFieldKeys = [],
}: {
  initial: Record<string, any>;
  category?: string | null;
  children?: ReactNode;
  quickFields?: boolean;
  fieldKeys?: string[];
  separatePossession?: boolean;
  excludeFieldKeys?: string[];
}) {
  if (quickFields || fieldKeys)
    return (fieldKeys ?? quickKeys).map((key) => (
      <PropertyExtraField key={key} field={PROPERTY_FIELDS.find((field) => field.key === key)!} initial={initial} />
    ));
  return (
    <details className="rounded-xl border border-line p-4">
      <summary className="cursor-pointer text-sm font-semibold">Additional property details</summary>
      <p className="my-3 text-xs text-muted">
        Only record known facts. Empty fields remain unknown. “Featured dealer” is a source label, not a BrokerIQ endorsement.
      </p>
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        {visiblePropertyFields()
          .filter((field) => !quickKeys.includes(field.key) && !excludeFieldKeys.includes(field.key) && (!separatePossession || field.key !== 'possessionDate'))
          .map((field) => (
            <div key={field.key} hidden={Boolean(category && field.categories && !field.categories.includes(category))}>
              <PropertyExtraField field={field} initial={initial} />
            </div>
          ))}
      </div>
      <fieldset className="mt-4">
        <legend className="text-xs font-semibold">Amenities & facilities</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {PROPERTY_AMENITIES.map((a) => (
            <label key={a} className="flex gap-2 text-xs">
              <input type="checkbox" name="amenities" value={a} defaultChecked={initial.amenities?.includes(a)} />
              {a.replace(/_/g, ' ')}
            </label>
          ))}
        </div>
      </fieldset>
    </details>
  );
}
export function readPropertyExtras(form: HTMLFormElement) {
  const values = new FormData(form);
  const details: Record<string, any> = {};
  for (const f of PROPERTY_FIELDS) {
    if (f.kind === 'multi') {
      if (values.get(`details.${f.key}.touched`) === 'true') details[f.key] = values.getAll(`details.${f.key}`).map(String).filter(Boolean);
      continue;
    }
    const raw = values.get(`details.${f.key}`);
    if (raw !== null) details[f.key] = raw === '' ? null : f.kind === 'number' ? Number(raw) : f.kind === 'boolean' ? raw === 'true' : raw;
  }
  return {
    details,
    amenities: values.getAll('amenities').map(String),
  };
}
