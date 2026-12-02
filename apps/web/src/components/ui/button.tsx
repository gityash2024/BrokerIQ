'use client';
import { InlineLoader } from '@/components/ui/request-loader';
import { forwardRef } from 'react';
import { toast } from 'sonner';
import Link from 'next/link';
import { cn } from '@/lib/utils';

const variants = {
  primary: 'action-primary bg-brand-600 text-white active:scale-[0.98]',
  accent: 'bg-saffron-500 text-slate-950 hover:bg-saffron-400 shadow-sm shadow-saffron-500/30 active:scale-[0.98]',
  secondary: 'action-secondary text-fg active:scale-[0.98]',
  dangerOutline: 'action-danger-outline active:scale-[0.98]',
  ghost: 'text-muted hover:bg-surface-2 hover:text-fg',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 active:scale-[0.98]',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 active:scale-[0.98]',
  whatsapp: 'bg-[#25D366] text-slate-950 hover:bg-[#1fb857] active:scale-[0.98]',
  link: 'text-brand-600 hover:underline px-0 h-auto',
} as const;
const sizes = {
  xs: 'min-h-7 px-2.5 py-1 text-xs gap-1 rounded-lg',
  sm: 'min-h-8 px-3 py-1.5 text-sm gap-1.5 rounded-lg',
  md: 'min-h-9 px-3.5 py-2 text-sm gap-2 rounded-lg',
  lg: 'min-h-11 px-5 py-2.5 text-base gap-2 rounded-xl',
  icon: 'size-9 shrink-0 rounded-lg',
  'icon-sm': 'size-8 shrink-0 rounded-lg',
} as const;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
  href?: string;
  external?: boolean;
  access?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { access = true, variant = 'primary', size = 'md', loading, className, children, href, external, disabled, ...rest },
  ref,
) {
  const cls = cn(
    'ui-button inline-flex min-w-0 items-center justify-center text-center font-semibold leading-snug transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:pointer-events-none disabled:opacity-50 select-none touch-manipulation',
    variants[variant],
    sizes[size],
    className,
  );
  const content = (
    <>
      {loading && <InlineLoader className="size-4" />}
      {children}
    </>
  );
  const linkProps = {
    id: rest.id,
    title: rest.title,
    'aria-label': rest['aria-label'],
    'aria-describedby': rest['aria-describedby'],
    'aria-current': rest['aria-current'],
    tabIndex: rest.tabIndex,
    onClick: rest.onClick as unknown as React.MouseEventHandler<HTMLAnchorElement> | undefined,
  };
  if (!access)
    return (
      <button
        ref={ref}
        type="button"
        aria-disabled="true"
        className={cn(cls, 'opacity-60')}
        title="Ask your Broker Admin for permission to use this action."
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toast.info('Ask your Broker Admin for permission to use this action.');
        }}
      >
        {content}
      </button>
    );
  if (href && !disabled && !loading)
    return external ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls} {...linkProps}>
        {content}
      </a>
    ) : (
      <Link href={href} className={cls} {...linkProps}>
        {content}
      </Link>
    );
  return (
    <button ref={ref} className={cls} disabled={disabled || loading} {...rest}>
      {content}
    </button>
  );
});
