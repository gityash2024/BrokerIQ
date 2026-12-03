'use client';
import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { CalendarDays } from 'lucide-react';
import { displayCalendarDate, parseCalendarInput } from '@brokeriq/shared';
export const DateInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function DateInput(
  { type = 'date', value, defaultValue, onChange, className, ...p },
  ref,
) {
  const mode = type as 'date' | 'datetime-local' | 'month';
  const [local, setLocal] = useState(String(defaultValue ?? ''));
  const current = value == null ? local : String(value);
  const show = (v: string) => (mode === 'month' ? v.replace(/^(\d{4})-(\d{2})$/, '$2/$1') : displayCalendarDate(v));
  const [draft, setDraft] = useState(show(current));
  const text = useRef<HTMLInputElement | null>(null);
  const [fieldLabel, setFieldLabel] = useState(p['aria-label'] ?? '');
  useEffect(() => {
    const labelledBy = p['aria-labelledby']
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent)
      .filter(Boolean)
      .join(' ');
    const label =
      p['aria-label'] ||
      labelledBy ||
      Array.from(text.current?.labels ?? [])
        .map((label) => label.textContent)
        .join(' ')
        .trim();
    setFieldLabel(label);
  }, [p['aria-label'], p['aria-labelledby'], p.id]);
  useEffect(() => setDraft(show(current)), [current, mode]);
  const update = (next: string) => {
    setLocal(next);
    onChange?.({ target: { value: next, name: p.name }, currentTarget: { value: next, name: p.name } } as any);
  };
  const commit = (next: string) => {
    setDraft(next);
    const parsed = parseCalendarInput(next, mode);
    const valid = parsed != null && (!p.min || !parsed || parsed >= p.min) && (!p.max || !parsed || parsed <= p.max);
    text.current?.setCustomValidity(valid ? '' : 'Enter a valid date in day/month/year format within the allowed range.');
    if (valid) update(parsed!);
  };
  return (
    <span className="relative block w-full min-w-0">
      <input
        {...p}
        aria-label={p['aria-label'] ?? (p['aria-labelledby'] ? undefined : fieldLabel || undefined)}
        ref={(el) => {
          text.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        type="text"
        name={undefined}
        value={draft}
        onChange={(e) => commit(e.target.value)}
        placeholder={mode === 'month' ? 'MM/YYYY' : mode === 'datetime-local' ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY'}
        className={className || 'h-11 w-full rounded-xl border border-line bg-surface px-3.5 pr-12 text-sm text-fg'}
        style={{ ...p.style, paddingRight: 48 }}
      />
      <input type="hidden" name={p.name} value={current} disabled={p.disabled} />
      <span className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl border-l border-line text-brand-600">
        <CalendarDays className="size-4" aria-hidden="true" />
        <input
          type={mode}
          aria-label={`Choose ${fieldLabel || 'date'}`}
          value={current}
          min={p.min}
          max={p.max}
          disabled={p.disabled}
          readOnly={p.readOnly}
          onChange={(e) => {
            text.current?.setCustomValidity('');
            setDraft(show(e.target.value));
            update(e.target.value);
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
    </span>
  );
});
