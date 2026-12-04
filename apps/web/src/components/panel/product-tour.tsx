'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Compass } from 'lucide-react';
import { productGuidance } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import type { Driver } from 'driver.js';

export function WorkspaceProductTour() {
  const pathname = usePathname();
  const { user } = useAuth();
  const guide = productGuidance(pathname);
  const tour = useRef<Driver | null>(null),
    ticket = useRef(0);
  const [welcome, setWelcome] = useState(false);
  const key = `biq.tour.v1:${user?.id}:${user?.role}:${guide.key}`;
  useEffect(() => {
    ticket.current++;
    tour.current?.destroy();
    try {
      setWelcome(!localStorage.getItem(key));
    } catch {}
    return () => {
      ticket.current++;
      tour.current?.destroy();
    };
  }, [key, pathname]);
  function dismiss() {
    try {
      localStorage.setItem(key, 'seen');
    } catch {}
    setWelcome(false);
  }
  async function start() {
    dismiss();
    const version = ++ticket.current;
    const { driver } = await import('driver.js');
    if (version !== ticket.current) return;
    const steps = guide.steps.map((s) => {
      const target = s.target ? document.querySelector<HTMLElement>(s.target) : null;
      const box = target?.getBoundingClientRect();
      return { element: target && box && box.width > 0 && box.height > 0 ? target : undefined, popover: { title: s.title, description: s.description } };
    });
    tour.current = driver({
      steps,
      animate: !matchMedia('(prefers-reduced-motion: reduce)').matches,
      showProgress: true,
      allowClose: true,
      disableActiveInteraction: true,
      popoverClass: 'biq-product-tour',
      nextBtnText: 'Next',
      prevBtnText: 'Back',
      doneBtnText: 'Done',
      overlayColor: '#1e1b4b',
      overlayOpacity: 0.55,
      stageRadius: 12,
      onDestroyed: () => {
        tour.current = null;
      },
    });
    tour.current.drive();
  }
  return (
    <div className="relative">
      <Button variant="ghost" size="icon" aria-label="Product tour" title="Product tour" onClick={() => void start()}>
        <Compass className="size-5" />
      </Button>
      {welcome && (
        <div className="tour-welcome" role="status">
          <strong>Explore this workspace</strong>
          <p>A short guide to the screen. Your data stays unchanged.</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void start()}>
              Start tour
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              Not now
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
