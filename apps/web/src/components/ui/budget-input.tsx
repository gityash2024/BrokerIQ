'use client';
import { useEffect, useRef, useState } from 'react';
import { budgetScale, formatINR } from '@brokeriq/shared';
import type { InputHTMLAttributes } from 'react';
export function BudgetInput({ purpose, value, defaultValue, onChange, ...props }: InputHTMLAttributes<HTMLInputElement> & { purpose?: string }) {
  const [local, setLocal] = useState(String(defaultValue ?? ''));
  const [manual, setManual] = useState(false);
  const [mode, setMode] = useState(purpose === 'SALE' ? 'SALE' : 'RENT');
  const current = value == null ? local : String(value);
  const range = useRef<HTMLInputElement>(null);
  useEffect(
    () => range.current?.setCustomValidity(props.required && current === '' ? 'Choose a budget or enter an exact amount.' : ''),
    [current, props.required],
  );
  const scale = budgetScale(purpose || mode);
  const update = (next: string) => {
    setLocal(next);
    onChange?.({ target: { value: next, name: props.name }, currentTarget: { value: next, name: props.name } } as any);
  };
  return (
    <div className="min-w-0 space-y-1.5">
      <input type="hidden" name={props.name} value={current} disabled={props.disabled} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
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
            disabled={props.disabled || props.readOnly}
            aria-label="Enter budget manually"
            aria-expanded={manual}
            onClick={() => setManual(!manual)}
            className="ui-button grid size-7 shrink-0 place-items-center rounded-lg border border-line text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            +
          </button>
          <button
            type="button"
            disabled={props.disabled || props.readOnly}
            aria-label="Clear budget"
            aria-describedby={props['aria-labelledby']}
            onClick={() => {
              update('');
              if (!onChange) props.onBlur?.({ target: { value: '', name: props.name } } as any);
            }}
            className="ui-button rounded-md px-1 text-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Clear
          </button>
        </div>
      </div>
      <input
        ref={range}
        id={props.id}
        aria-labelledby={props['aria-labelledby']}
        aria-label={props['aria-label'] || props.placeholder || 'Budget'}
        aria-valuetext={current === '' ? 'No limit' : formatINR(Number(current))}
        type="range"
        min={0}
        max={scale.max}
        step={scale.step}
        value={Math.min(scale.max, Number(current) || 0)}
        disabled={props.disabled || props.readOnly}
        onChange={(e) => update(e.target.value)}
        onBlur={(event) => props.onBlur?.({ ...event, target: { ...event.target, value: current, name: props.name } } as any)}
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
          id={props.id ? `${props.id}-manual` : undefined}
          aria-label={props['aria-label'] || props.placeholder || 'Exact budget'}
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
