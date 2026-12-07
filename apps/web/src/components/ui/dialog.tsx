'use client';
import * as D from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCallback, useId, useLayoutEffect, useRef } from 'react';

function useControlledDialogFocus(open: boolean) {
  const content = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const rememberOpener = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !content.current?.contains(active)) opener.current = active;
  }, []);
  // Capture before the Portal mounts auto-focused children as well as through Radix's normal autofocus event.
  useLayoutEffect(() => {
    if (open) rememberOpener();
  }, [open, rememberOpener]);
  return {
    ref: content,
    onOpenAutoFocus: rememberOpener,
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const target = opener.current;
      if (!target?.isConnected) return;
      const active = document.activeElement;
      const closing = event.target instanceof HTMLElement ? event.target : null;
      // A contextual action may deliberately move focus after closing; keep that destination.
      if (active instanceof HTMLElement && active !== document.body && active !== target && !closing?.contains(active)) return;
      const dialogs = document.querySelectorAll<HTMLElement>(
        '[role="dialog"][aria-modal="true"][data-state="open"], [role="alertdialog"][aria-modal="true"][data-state="open"]',
      );
      const activeDialog = dialogs.item(dialogs.length - 1);
      // A nested parent may receive its opener; an unrelated/new dialog keeps its own focus scope.
      if (activeDialog && !activeDialog.contains(target)) return;
      target.focus({ preventScroll: true });
    },
  };
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  scrollKey,
  dir,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  scrollKey?: string;
  dir?: 'ltr' | 'rtl';
}) {
  const w = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  const descriptionId = useId();
  const titleId = useId();
  const focus = useControlledDialogFocus(open);
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm data-[state=open]:animate-[fade-up_.2s_ease]" />
        <D.Content
          {...focus}
          dir={dir}
          aria-modal="true"
          aria-label={typeof title === 'string' ? title : undefined}
          aria-labelledby={typeof title === 'string' ? undefined : titleId}
          aria-describedby={description ? descriptionId : undefined}
          className={cn(
            'workspace-dialog fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-xl outline-none',
            w,
          )}
        >
          {(title || description) && (
            <div className="shrink-0 rounded-t-2xl border-b border-line bg-surface-2 px-4 py-4 sm:px-5">
              {title && (
                <D.Title id={titleId} className={cn(dir === 'rtl' ? 'pl-8' : 'pr-8', 'font-display text-lg font-semibold')}>
                  {title}
                </D.Title>
              )}
              {description && (
                <D.Description id={descriptionId} className="mt-1 text-sm text-muted">
                  {description}
                </D.Description>
              )}
            </div>
          )}
          {!title && (
            <D.Title id={titleId} className="sr-only">
              Workspace details
            </D.Title>
          )}
          <div data-route-scroll={scrollKey} className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
            {children}
          </div>
          {footer && (
            <div className="flex shrink-0 flex-wrap justify-end gap-2 rounded-b-2xl border-t border-line bg-surface-2 px-4 py-3 sm:px-5">{footer}</div>
          )}
          <D.Close
            className={cn(
              'absolute top-3 grid size-11 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-fg',
              dir === 'rtl' ? 'left-3' : 'right-3',
            )}
            aria-label="Close"
          >
            <X className="size-5" />
          </D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Sheet({
  open,
  onOpenChange,
  title,
  children,
  side = 'right',
  className,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  side?: 'right' | 'left' | 'bottom';
  className?: string;
}) {
  const titleId = useId();
  const pos = {
    right: 'right-0 top-0 h-dvh w-full max-w-md border-l',
    left: 'left-0 top-0 h-dvh w-[85vw] max-w-xs border-r',
    bottom: 'bottom-0 left-0 max-h-[88dvh] w-full rounded-t-3xl border-t',
  }[side];
  const focus = useControlledDialogFocus(open);
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-sm" />
        <D.Content
          {...focus}
          aria-modal="true"
          aria-label={typeof title === 'string' ? title : undefined}
          aria-labelledby={typeof title === 'string' ? undefined : titleId}
          aria-describedby={undefined}
          className={cn('fixed z-50 flex flex-col border-line bg-surface shadow-2xl outline-none', pos, className)}
        >
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <D.Title id={titleId} className="font-display text-lg font-semibold">
              {title || 'Workspace details'}
            </D.Title>
            <D.Close className="grid size-11 place-items-center rounded-xl text-muted hover:bg-surface-2" aria-label="Close">
              <X className="size-5" />
            </D.Close>
          </div>
          <div className="flex-1 overflow-y-auto">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
