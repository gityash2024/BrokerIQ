'use client';

import { useId, useState } from 'react';

export type ProductGallery = {
  title: string;
  mobile?: boolean;
  screenshots: { src: string; label: string; caption: string }[];
};

export function ProductTour({ galleries }: { galleries: ProductGallery[] }) {
  const id = useId();
  const [role, setRole] = useState(() =>
    Math.max(
      0,
      galleries.findIndex((item) => item.title === 'Broker workspace'),
    ),
  );
  const [screen, setScreen] = useState(0);
  const gallery = galleries[role];
  const shot = gallery?.screenshots[screen];
  if (!gallery || !shot) return null;

  function selectRole(index: number) {
    setRole(index);
    setScreen(0);
  }

  return (
    <div className="biq-tour">
      <div className="biq-tour-tabs" role="tablist" aria-label="Product experiences">
        {galleries.map((item, index) => (
          <button
            key={item.title}
            id={`${id}-tab-${index}`}
            role="tab"
            type="button"
            aria-selected={index === role}
            aria-controls={`${id}-panel`}
            tabIndex={index === role ? 0 : -1}
            onClick={() => selectRole(index)}
            onKeyDown={(event) => {
              const next =
                event.key === 'ArrowRight'
                  ? (index + 1) % galleries.length
                  : event.key === 'ArrowLeft'
                    ? (index + galleries.length - 1) % galleries.length
                    : event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? galleries.length - 1
                        : null;
              if (next === null) return;
              event.preventDefault();
              selectRole(next);
              document.getElementById(`${id}-tab-${next}`)?.focus();
            }}
          >
            {item.title}
          </button>
        ))}
      </div>
      <div className="biq-tour-panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${role}`}>
        <div className={`biq-tour-stage${gallery.mobile ? ' biq-tour-stage--mobile' : ''}`}>
          <a href={shot.src} aria-label={`Open screenshot: ${shot.label}`}>
            <img key={shot.src} src={shot.src} alt={shot.label} width={gallery.mobile ? 1080 : 1440} height={gallery.mobile ? 2400 : 1000} loading="lazy" />
          </a>
        </div>
        <div className="biq-tour-controls">
          <div>
            <h3>{gallery.title}</h3>
            <p>Choose a screen to explore.</p>
          </div>
          <div className="biq-tour-screens" aria-label={`${gallery.title} screens`}>
            {gallery.screenshots.map((item, index) => (
              <button key={item.src} type="button" aria-pressed={index === screen} onClick={() => setScreen(index)}>
                {item.label}
                <span aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
          <p className="biq-tour-caption">{shot.caption}</p>
          <a className="biq-tour-open" href={shot.src}>
            Open full-size screenshot <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </div>
  );
}
