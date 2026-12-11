'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpToLine, MoveVertical } from 'lucide-react';

export function ListJump({ totalPages = 1, page = 1, onPage }: { totalPages?: number; page?: number; onPage?: (page: number) => void }) {
  const [visible, setVisible] = useState(false);
  const [eligible, setEligible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const engaged = useRef({ hover: false, focus: false, pressed: false });
  const pathname = usePathname();
  const scheduleHide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!Object.values(engaged.current).some(Boolean)) setVisible(false);
    }, 1500);
  };
  useEffect(() => {
    engaged.current = { hover: false, focus: false, pressed: false };
    setVisible(false);
    const measure = () => {
      const allowed = window.scrollY >= window.innerHeight * 1.75;
      setEligible(allowed);
      if (!allowed) setVisible(false);
    };
    const scroll = () => {
      measure();
      if (window.scrollY >= window.innerHeight * 1.75) setVisible(true);
      scheduleHide();
    };
    const releasePress = () => {
      if (engaged.current.pressed) {
        engaged.current.pressed = false;
        scheduleHide();
      }
    };
    measure();
    window.addEventListener('pointerup', releasePress);
    window.addEventListener('pointercancel', releasePress);
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('pointerup', releasePress);
      window.removeEventListener('pointercancel', releasePress);
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('resize', measure);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [pathname]);
  if (!eligible) return null;

  function jump(to: 'top' | 'middle' | 'bottom') {
    const targetPage = to === 'top' ? 1 : to === 'middle' ? Math.ceil(totalPages / 2) : totalPages;
    if (onPage && targetPage !== page) {
      onPage(targetPage);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const end = document.documentElement.scrollHeight - window.innerHeight;
    const top = to === 'top' ? 0 : to === 'middle' ? end / 2 : end;
    window.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  return (
    <div
      aria-label="Jump in results"
      onPointerEnter={() => {
        engaged.current.hover = true;
        setVisible(true);
      }}
      onPointerLeave={() => {
        engaged.current.hover = false;
        scheduleHide();
      }}
      onPointerDownCapture={() => {
        engaged.current.pressed = true;
        setVisible(true);
      }}
      onPointerUpCapture={() => {
        engaged.current.pressed = false;
        scheduleHide();
      }}
      onPointerCancel={() => {
        engaged.current.pressed = false;
        scheduleHide();
      }}
      onFocusCapture={() => {
        engaged.current.focus = true;
        setVisible(true);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          engaged.current.focus = false;
          scheduleHide();
        }
      }}
      className={`fixed bottom-36 right-4 z-20 grid gap-1 rounded-2xl border border-line bg-surface p-1.5 shadow-lg transition-opacity motion-reduce:transition-none lg:bottom-24 ${visible ? 'opacity-100' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'}`}
    >
      {(
        [
          { key: 'top', label: 'Start of results', Icon: ArrowUpToLine },
          { key: 'middle', label: 'Middle of results', Icon: MoveVertical },
          { key: 'bottom', label: 'End of results', Icon: ArrowDownToLine },
        ] as const
      ).map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          title={label}
          aria-label={label}
          onClick={() => jump(key)}
          className="grid size-11 place-items-center rounded-xl text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}

const listingRoutes = new Set([
  '/broker/leads',
  '/broker/pipeline',
  '/broker/follow-ups',
  '/broker/visits',
  '/broker/inbox',
  '/broker/team',
  '/broker/listings',
  '/broker/deals',
  '/broker/invoices',
  '/broker/owners',
  '/broker/automations',
  '/user/search',
  '/user/account/saved',
  '/user/account/messages',
  '/owner',
  '/admin/team',
  '/admin/business',
  '/admin/organic/supply',
  '/admin/organic/demand',
  '/admin/organic/delivery',
  '/admin/organic/sources',
  '/blog',
  '/brokers',
  '/projects',
  '/localities',
]);

export function WorkspaceListJump() {
  const pathname = usePathname();
  return listingRoutes.has(pathname) ? <ListJump key={pathname} /> : null;
}
