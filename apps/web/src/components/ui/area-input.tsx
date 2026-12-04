'use client';
import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { areaScale, formatAreaAmount } from '@brokeriq/shared';
export function AreaInput({ unit, value, defaultValue, onChange, ...props }: InputHTMLAttributes<HTMLInputElement> & { unit?: string | null }) {
  const [local, setLocal] = useState(String(defaultValue ?? '')),
    [manual, setManual] = useState(false);
  const current = value == null ? local : String(value),
    scale = areaScale(unit);
  const range = useRef<HTMLInputElement>(null);
  useEffect(
    () => range.current?.setCustomValidity(props.required && current === '' ? 'Choose an area or enter an exact value.' : ''),
    [current, props.required],
  );
  const update = (next: string) => {
    setLocal(next);
    onChange?.({ target: { value: next, name: props.name }, currentTarget: { value: next, name: props.name } } as any);
  };
  const label = unit ? ` ${scale.label}` : '';
  return (
    <div className="min-w-0 space-y-1.5">
      <input type="hidden" name={props.name} value={current} disabled={props.disabled} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold tabular-nums">{current === '' ? 'Not set' : formatAreaAmount(Number(current)) + label}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={props.disabled || props.readOnly}
            aria-label="Enter area manually"
            aria-expanded={manual}
            onClick={() => setManual(!manual)}
            className="ui-button grid size-7 shrink-0 place-items-center rounded-lg border border-line text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            +
          </button>
          <button
            type="button"
            disabled={props.disabled || props.readOnly}
            aria-label="Clear area"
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
        aria-label={props['aria-label'] || props.placeholder || 'Area'}
        aria-valuetext={current === '' ? 'Not set' : formatAreaAmount(Number(current)) + label}
        type="range"
        min={0}
        max={scale.max}
        step={scale.step}
        value={Math.min(scale.max, Number(current) || 0)}
        disabled={props.disabled || props.readOnly}
        onChange={(event) => update(event.target.value)}
        onBlur={(event) => props.onBlur?.({ ...event, target: { ...event.target, value: current, name: props.name } } as any)}
        className="h-6 w-full accent-brand-600"
      />
      <div className="flex justify-between text-[10px] text-muted">
        <span>0</span>
        <span>
          {formatAreaAmount(scale.max)}
          {label}
        </span>
      </div>
      {manual && (
        <input
          {...props}
          id={props.id ? `${props.id}-manual` : undefined}
          aria-label={props['aria-label'] || props.placeholder || 'Exact area'}
          name={undefined}
          type="number"
          min={0}
          step="any"
          value={current}
          onChange={(event) => update(event.target.value)}
          placeholder="Enter exact area"
          className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm"
        />
      )}
      {Number(current) > scale.max && !manual && <p className="text-xs text-muted">Saved area retained. Use + to edit.</p>}
    </div>
  );
}
