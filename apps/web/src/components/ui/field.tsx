'use client';
import { createContext, useContext, useId, forwardRef } from 'react';
import { DateInput } from './date-input';
import { BudgetInput } from './budget-input';
import { AreaInput } from './area-input';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

const FieldContext = createContext<{ id: string; labelledby?: string; description?: string; invalid: boolean; required?: boolean } | null>(null);
export const useFieldControl = () => useContext(FieldContext);
const base =
  'ui-field-control w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm leading-5 text-fg placeholder:text-subtle transition-[border-color,box-shadow] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/15 disabled:opacity-60';

export const Input = forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon?: React.ReactNode; budget?: boolean; budgetPurpose?: string; area?: boolean; areaUnit?: string | null }
>(function Input({ className, icon, budget, budgetPurpose, area, areaUnit, ...p }, ref) {
  const field = useContext(FieldContext);
  const accessibility = {
    id: p.id ?? field?.id,
    'aria-label': p['aria-label'] ?? (field ? undefined : p.placeholder),
    'aria-labelledby': p['aria-labelledby'] ?? (p['aria-label'] ? undefined : field?.labelledby),
    'aria-describedby': p['aria-describedby'] ?? field?.description,
    'aria-invalid': p['aria-invalid'] ?? field?.invalid,
    required: p.required ?? field?.required,
  };
  if (['date', 'datetime-local', 'month'].includes(p.type || ''))
    return <DateInput {...p} {...accessibility} ref={ref} className={cn(base, 'h-10', className)} />;
  if (budget || /budget/i.test(p.name || '')) return <BudgetInput {...p} {...accessibility} purpose={budgetPurpose} />;
  if (area || (p.type === 'number' && /^(min|max|plot|super|carpet|builtUp|land)?area$/i.test(p.name || '')))
    return <AreaInput {...p} {...accessibility} unit={areaUnit} />;
  if (icon)
    return (
      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-subtle">{icon}</span>
        <input ref={ref} className={cn(base, 'h-10 pl-10', className)} {...p} {...accessibility} />
      </div>
    );
  return <input ref={ref} className={cn(base, 'h-10', className)} {...p} {...accessibility} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  const field = useContext(FieldContext);
  return (
    <textarea
      ref={ref}
      className={cn(base, 'min-h-24 py-3 leading-6', className)}
      {...p}
      id={p.id ?? field?.id}
      aria-label={p['aria-label'] ?? (field ? undefined : p.placeholder)}
      aria-labelledby={p['aria-labelledby'] ?? (p['aria-label'] ? undefined : field?.labelledby)}
      aria-describedby={p['aria-describedby'] ?? field?.description}
      aria-invalid={p['aria-invalid'] ?? field?.invalid}
      required={p.required ?? field?.required}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  const field = useContext(FieldContext);
  return (
    <div className="relative">
      <select
        ref={ref}
        className={cn(base, 'h-10 appearance-none pr-9', className)}
        {...p}
        id={p.id ?? field?.id}
        aria-labelledby={p['aria-labelledby'] ?? (p['aria-label'] ? undefined : field?.labelledby)}
        aria-describedby={p['aria-describedby'] ?? field?.description}
        aria-invalid={p['aria-invalid'] ?? field?.invalid}
        required={p.required ?? field?.required}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-subtle" />
    </div>
  );
});

export function Label({ children, className, required, ...p }: React.LabelHTMLAttributes<HTMLLabelElement> & { required?: boolean }) {
  return (
    <label className={cn('mb-1.5 block text-[13px] font-semibold text-fg', className)} {...p}>
      {children}
      {required && (
        <span aria-hidden="true" className="ml-0.5 text-rose-500">
          *
        </span>
      )}
    </label>
  );
}

export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <FieldContext.Provider
      value={{ id, labelledby: label ? id + '-label' : undefined, description: error || hint ? id + '-description' : undefined, invalid: !!error, required }}
    >
      <div className={className}>
        {label && (
          <Label id={id + '-label'} htmlFor={id} required={required}>
            {label}
          </Label>
        )}
        {children}
        {error ? (
          <p id={id + '-description'} role="alert" className="mt-1 text-xs text-rose-500">
            {error}
          </p>
        ) : hint ? (
          <p id={id + '-description'} className="mt-1 text-xs text-subtle">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export function Chip({ active, children, onClick, className }: { active?: boolean; children: React.ReactNode; onClick?: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'ui-chip inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-[background-color,border-color,color,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 active:scale-[0.98]',
        active
          ? 'border-brand-600 bg-brand-600 text-white shadow-sm shadow-brand-600/30'
          : 'border-line bg-surface text-muted hover:border-brand-300 hover:text-fg',
        className,
      )}
    >
      {children}
    </button>
  );
}
