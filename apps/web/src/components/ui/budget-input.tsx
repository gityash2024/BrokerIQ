'use client';
import { useState } from 'react';
import { budgetScale, formatINR } from '@brokeriq/shared';
import type { InputHTMLAttributes } from 'react';
export function BudgetInput({ purpose, value, defaultValue, onChange, ...props }: InputHTMLAttributes<HTMLInputElement> & { purpose?: string }) {
  const [local, setLocal] = useState(String(defaultValue ?? ''));
  const [manual, setManual] = useState(false);
  const [mode, setMode] = useState(purpose === 'SALE' ? 'SALE' : 'RENT');
  const current = value == null ? local : String(value);
  const scale = budgetScale(purpose || mode);
  const update = (next: string) => {
    setLocal(next);
    onChange?.({ target: { value: next, name: props.name }, currentTarget: { value: next, name: props.name } } as any);
  };
  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-line bg-surface px-3 py-2">
      <input type="hidden" name={props.name} value={current} />
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold tabular-nums">{current === '' ? 'No limit' : formatINR(Number(current))}</span>
        <div className="flex items-center gap-2">
          {!purpose && (
            <select
              aria-label="Budget scale"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="max-w-24 rounded border border-line bg-surface text-xs"
            >
              <option value="RENT">Rent</option>
              <option value="SALE">Sale</option>
            </select>
          )}
          <button
            type="button"
            disabled={props.disabled}
            aria-label="Enter budget manually"
            aria-expanded={manual}
            onClick={() => setManual(!manual)}
            className="grid size-7 shrink-0 place-items-center rounded-lg border border-line text-base font-bold"
          >
            +
          </button>
          <button type="button" disabled={props.disabled} onClick={() => update('')} className="text-muted">
            Clear
          </button>
        </div>
      </div>
      <input
        id={props.id}
        aria-label={props['aria-label'] || props.placeholder || 'Budget'}
        aria-valuetext={current === '' ? 'No limit' : formatINR(Number(current))}
        type="range"
        min={0}
        max={scale.max}
        step={scale.step}
        value={Math.min(scale.max, Number(current) || 0)}
        disabled={props.disabled}
        onChange={(e) => update(e.target.value)}
        className="h-6 w-full accent-brand-600"
      />
      <div className="flex justify-between text-[10px] text-muted">
        <span>₹0</span>
        <span>
          {formatINR(scale.max)}
          {(purpose || mode) === 'RENT' ? ' /month' : ''}
        </span>
      </div>
      {manual && (
        <input
          {...props}
          name={undefined}
          type="number"
          min={0}
          step="any"
          value={current}
          onChange={(e) => update(e.target.value)}
          placeholder="Enter exact amount ₹"
          className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm"
        />
      )}
      {Number(current) > scale.max && !manual && <p className="text-xs text-muted">Saved amount retained. Use + to edit.</p>}
    </div>
  );
}
