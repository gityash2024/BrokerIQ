'use client';

import { useEffect, useRef } from 'react';

/** Progressive enhancement: the server-rendered landing stays readable without JS. */
export function LandingMotion() {
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = marker.current?.closest<HTMLElement>('.biq-landing');
    if (!root || !('IntersectionObserver' in window)) return;

    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const hero = root.querySelector<HTMLElement>('.biq-hero-canvas');
    const preview = root.querySelector<HTMLElement>('.biq-hero-art');
    const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-biq-reveal]'));
    const scenes = Array.from(root.querySelectorAll<HTMLElement>('[data-biq-scroll]'));
    const visibleScenes = new Set<HTMLElement>();
    let sceneObserver: IntersectionObserver | undefined;
    let observer: IntersectionObserver | undefined;
    let frame = 0;
    let entranceFrame = 0;

    function updateProgress() {
      frame = 0;
      if (!root) return;
      const bounds = root.getBoundingClientRect();
      const distance = Math.max(1, bounds.height - window.innerHeight);
      const progress = Math.max(0, Math.min(1, -bounds.top / distance));
      root.style.setProperty('--biq-progress', String(progress));
      const heroBounds = hero?.getBoundingClientRect();
      const depth = heroBounds && !preference.matches && !document.hidden ? Math.max(0, Math.min(1, -heroBounds.top / heroBounds.height)) : 0;
      root.style.setProperty('--biq-hero-depth', String(depth));
      if (!preference.matches && !document.hidden) {
        for (const scene of visibleScenes) {
          const box = scene.getBoundingClientRect();
          const position = Math.max(0, Math.min(1, (window.innerHeight - box.top) / (window.innerHeight + box.height)));
          scene.style.setProperty('--biq-scene-progress', String(position));
        }
      }
    }

    function scheduleProgress() {
      if (!frame && !document.hidden) frame = window.requestAnimationFrame(updateProgress);
    }

    function configureMotion() {
      observer?.disconnect();
      window.cancelAnimationFrame(entranceFrame);
      for (const target of targets) {
        target.removeAttribute('data-biq-ready');
        target.removeAttribute('data-biq-visible');
      }
      if (preference.matches) return;

      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.setAttribute('data-biq-visible', '');
              observer?.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.12, rootMargin: '0px 0px -24px 0px' },
      );

      for (const target of targets) target.setAttribute('data-biq-ready', '');
      // Separate the initial and revealed styles so above-the-fold content animates too.
      entranceFrame = window.requestAnimationFrame(() => {
        for (const target of targets) observer?.observe(target);
      });
    }

    function revealFocusedContent(event: FocusEvent) {
      if (!(event.target instanceof Element)) return;
      let target = event.target.closest<HTMLElement>('[data-biq-reveal]');
      while (target && root?.contains(target)) {
        target.setAttribute('data-biq-visible', '');
        observer?.unobserve(target);
        target = target.parentElement?.closest<HTMLElement>('[data-biq-reveal]') ?? null;
      }
    }

    function navigateSection(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
      const href = link?.getAttribute('href');
      const section = href ? Array.from(root!.querySelectorAll<HTMLElement>('[id]')).find((node) => `#${node.id}` === href) : null;
      if (!section) return;
      event.preventDefault();
      section.scrollIntoView({ behavior: preference.matches ? 'instant' : 'smooth', block: 'start' });
      window.history.pushState(null, '', href);
      section.focus({ preventScroll: true });
      link?.closest('details.biq-mobile-menu')?.removeAttribute('open');
    }

    function tiltPreview(event: PointerEvent) {
      if (!preview || preference.matches || !finePointer.matches) return;
      const box = preview.getBoundingClientRect();
      preview.style.setProperty('--biq-tilt-x', `${((event.clientY - box.top) / box.height - 0.5) * -3}deg`);
      preview.style.setProperty('--biq-tilt-y', `${((event.clientX - box.left) / box.width - 0.5) * 3}deg`);
    }
    function resetPreview() {
      preview?.style.removeProperty('--biq-tilt-x');
      preview?.style.removeProperty('--biq-tilt-y');
    }
    function resetMotion() {
      resetPreview();
      if (document.hidden || preference.matches) {
        window.cancelAnimationFrame(frame);
        frame = 0;
        root?.style.setProperty('--biq-hero-depth', '0');
        for (const scene of scenes) scene.style.removeProperty('--biq-scene-progress');
      } else scheduleProgress();
    }
    function closeMenu(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const menu = root?.querySelector<HTMLDetailsElement>('.biq-mobile-menu[open]');
      menu?.removeAttribute('open');
      menu?.querySelector<HTMLElement>('summary')?.focus();
    }

    sceneObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const scene = entry.target as HTMLElement;
          if (entry.isIntersecting) visibleScenes.add(scene);
          else visibleScenes.delete(scene);
        }
        scheduleProgress();
      },
      { rootMargin: '120px 0px' },
    );
    for (const scene of scenes) sceneObserver.observe(scene);
    configureMotion();
    updateProgress();
    preference.addEventListener('change', configureMotion);
    preference.addEventListener('change', resetMotion);
    document.addEventListener('visibilitychange', resetMotion);
    preview?.addEventListener('pointermove', tiltPreview);
    preview?.addEventListener('pointerleave', resetPreview);
    preview?.addEventListener('focusin', resetPreview);
    root.addEventListener('keydown', closeMenu);
    window.addEventListener('scroll', scheduleProgress, { passive: true });
    window.addEventListener('resize', scheduleProgress);
    root.addEventListener('focusin', revealFocusedContent);
    root.addEventListener('click', navigateSection);
    return () => {
      observer?.disconnect();
      sceneObserver?.disconnect();
      visibleScenes.clear();
      for (const scene of scenes) scene.style.removeProperty('--biq-scene-progress');
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(entranceFrame);
      preference.removeEventListener('change', configureMotion);
      preference.removeEventListener('change', resetMotion);
      document.removeEventListener('visibilitychange', resetMotion);
      preview?.removeEventListener('pointermove', tiltPreview);
      preview?.removeEventListener('pointerleave', resetPreview);
      preview?.removeEventListener('focusin', resetPreview);
      root.removeEventListener('keydown', closeMenu);
      resetPreview();
      window.removeEventListener('scroll', scheduleProgress);
      window.removeEventListener('resize', scheduleProgress);
      root.removeEventListener('focusin', revealFocusedContent);
      root.removeEventListener('click', navigateSection);
      for (const target of targets) {
        target.removeAttribute('data-biq-ready');
        target.removeAttribute('data-biq-visible');
      }
      root.style.removeProperty('--biq-progress');
      root.style.removeProperty('--biq-hero-depth');
    };
  }, []);

  return <span ref={marker} hidden aria-hidden="true" />;
}
