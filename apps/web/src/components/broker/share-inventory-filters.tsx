'use client';
import { SHARE_MEDIA_CHOICES } from '@brokeriq/shared';
import { AreaInput } from '@/components/ui/area-input';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { canonicalInventorySector, SHARE_FILTER_CHOICES, SHARE_FILTER_LABELS, readableValue, type ShareInventoryFilters } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { BudgetInput } from '@/components/ui/budget-input';
export function ShareInventoryFilterFields({ value, onChange }: { value: ShareInventoryFilters; onChange: (next: ShareInventoryFilters) => void }) {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const sectors = useQuery({
    queryKey: ['share-available-sectors', user?.id, user?.organization?.id],
    queryFn: () => api<{ sector: string }[]>('/inventory/sectors?folderMode=AVAILABLE'),
  });
  const choices = [...new Set([...(sectors.data ?? []).map((x) => canonicalInventorySector(x.sector)), ...(value.sectors ?? [])])].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  );
  const multi = (key: 'sectors' | keyof typeof SHARE_FILTER_CHOICES, label: string, options: readonly string[]) => (
    <details className="relative min-w-0 rounded-lg border border-line p-2" key={key}>
      <summary className="cursor-pointer text-xs font-semibold">
        {label}
        {value[key]?.length ? ` (${value[key]!.length})` : ''}
      </summary>
      <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
        {key === 'sectors' && (
          <input
            aria-label="Search sectors"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search sectors"
            className="w-full rounded border border-line bg-surface p-2 text-xs"
          />
        )}
        <div className="flex gap-3 text-xs">
          <button type="button" onClick={() => onChange({ ...value, [key]: options.slice() })}>
            Select all
          </button>
          <button type="button" onClick={() => onChange({ ...value, [key]: [] })}>
            Clear
          </button>
        </div>
        {options
          .filter((x) => key !== 'sectors' || x.toLowerCase().includes(search.toLowerCase()))
          .map((option) => (
            <label key={option} className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={!!value[key]?.includes(option)}
                onChange={() =>
                  onChange({ ...value, [key]: value[key]?.includes(option) ? value[key]!.filter((x) => x !== option) : [...(value[key] ?? []), option] })
                }
              />
              {key === 'configurations' && /^\d+$/.test(option) ? `${option} BHK` : readableValue(option)}
            </label>
          ))}
      </div>
    </details>
  );
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-surface-2 p-3 sm:grid-cols-2">
      <label className="text-xs font-semibold">
        Shareable media
        <select
          aria-label="Shareable media"
          value={value.media ?? ''}
          onChange={(event) => onChange({ ...value, media: (event.target.value || undefined) as ShareInventoryFilters['media'] })}
          className="mt-1 block w-full rounded-lg border border-line bg-surface p-2.5"
        >
          {SHARE_MEDIA_CHOICES.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
        <span className="mt-1 block font-normal text-muted">Filters loaded results; All checks every matching page.</span>
      </label>
      {multi('sectors', 'Sector / locality', choices)}
      {(Object.keys(SHARE_FILTER_CHOICES) as (keyof typeof SHARE_FILTER_CHOICES)[]).map((key) =>
        multi(key, SHARE_FILTER_LABELS[key], SHARE_FILTER_CHOICES[key]),
      )}
      {(['minBudget', 'maxBudget'] as const).map((key) => (
        <div key={key}>
          <p className="mb-1 text-xs">{key === 'minBudget' ? 'Minimum budget' : 'Maximum budget'}</p>
          <BudgetInput
            purpose={value.purposes?.length === 1 ? value.purposes[0] : undefined}
            value={value[key] ?? ''}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          />
        </div>
      ))}
      <label className="text-xs">
        Floor
        <input
          value={value.floor ?? ''}
          onChange={(e) => onChange({ ...value, floor: e.target.value })}
          className="mt-1 w-full rounded-lg border border-line bg-surface p-2"
        />
      </label>
      {(['minArea', 'maxArea'] as const).map((key) => (
        <label className="text-xs" key={key}>
          {key === 'minArea' ? 'Minimum area' : 'Maximum area'}
          <AreaInput
            unit={value.areaUnit}
            type="number"
            min={0}
            value={value[key] ?? ''}
            onChange={(e) => onChange({ ...value, [key]: e.target.value, areaUnit: value.areaUnit || 'SQ_FT' })}
            className="mt-1 w-full rounded-lg border border-line bg-surface p-2"
          />
        </label>
      ))}
      <label className="text-xs">
        Area unit
        <select
          value={value.areaUnit ?? ''}
          onChange={(e) => onChange({ ...value, areaUnit: e.target.value })}
          className="mt-1 w-full rounded-lg border border-line bg-surface p-2"
        >
          <option value="">Any</option>
          {['SQ_FT', 'SQ_YD', 'SQ_M', 'ACRE', 'HECTARE'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => onChange({})} className="text-left text-xs font-semibold text-brand-600">
        Reset filters
      </button>
    </div>
  );
}
