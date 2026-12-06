/** Scoped public-site composition; workspace and native control styles stay independent. */
export const styles = `
.biq-landing{position:relative;background:var(--bg,#f7f8fc);color:var(--fg,#0f172a);font-family:var(--font-inter),var(--font-deva),sans-serif;line-height:1.6}
.biq-landing *{box-sizing:border-box}
.biq-landing a{color:inherit;text-decoration:none;text-underline-offset:5px}
.biq-landing em{font-style:normal;color:inherit}
.biq-landing :is(a,button,summary):focus-visible{outline:3px solid #a5b4fc;outline-offset:4px}
.biq-landing ::selection{background:#c7d2fe;color:#1e1b4b}
.biq-landing h1,.biq-landing h2,.biq-landing h3{font-family:inherit;font-weight:600;line-height:1.15;letter-spacing:-.035em;margin:0;text-wrap:balance}
.biq-landing p{font-size:17px;line-height:1.65;margin:0;color:var(--muted,#475569)}
.biq-wrap{width:min(1240px,calc(100% - 64px));margin-inline:auto}
.biq-nav{position:absolute;top:20px;left:50%;transform:translateX(-50%);z-index:5;display:flex;align-items:center;justify-content:space-between;gap:20px;height:68px;padding:0 20px;background:var(--surface,#fff);border:1px solid var(--line,#e4e7f0);border-radius:16px;box-shadow:0 12px 36px -22px #08051f80}
.biq-logo{display:inline-flex;align-items:center;flex-shrink:0;gap:9px;white-space:nowrap;font-size:25px;font-weight:600;letter-spacing:-1px;line-height:1}
.biq-logo img{display:block;flex-shrink:0;object-fit:contain;width:36px;height:36px}
.biq-logo>span{color:var(--biq-accent,#f59e0b);margin-left:-9px}
.biq-nav>nav{display:flex;align-items:center;gap:24px;font-size:13px;font-weight:500}
.biq-nav>nav>a:not(.biq-button){padding-block:12px}
.biq-nav>nav>a:not(.biq-button):hover{color:var(--color-brand-700,#4338ca);text-decoration:underline}
.biq-preferences{display:flex;align-items:center;gap:2px;flex-shrink:0}
.biq-button,.biq-secondary{display:inline-flex;align-items:center;justify-content:center;gap:12px;min-height:48px;padding:12px 22px;border:1px solid transparent;border-radius:10px;font-size:14px;line-height:1.4;font-weight:600;transition:background .2s,border-color .2s,transform .2s,box-shadow .2s}
.biq-button{background:#4f46e5;color:#fff!important}
.biq-button:hover{background:#4338ca;box-shadow:0 8px 20px -12px #312e81}
.biq-secondary{background:var(--surface,#fff);border-color:var(--line,#e4e7f0)}
.biq-secondary:hover{border-color:#818cf8}
.biq-mobile-menu{display:none}
.biq-hero-canvas{position:relative;isolation:isolate;background:#160c3e;color:#fff;overflow:hidden}
.biq-hero-scene{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center;opacity:.38;z-index:-2;transform:translate3d(0,calc(var(--biq-hero-depth,0)*22px),0)}
.biq-hero-canvas:before{content:'';position:absolute;inset:0;background:linear-gradient(180deg,#160c3e70 0%,#160c3eaa 48%,#1e1b4b 100%);z-index:-1}
.biq-hero{position:relative;display:grid;justify-items:center;gap:40px;padding:146px 0 56px;text-align:center}
.biq-hero-copy{max-width:800px;min-width:0}
.biq-hero h1{font-size:clamp(44px,5.3vw,76px);line-height:1.06;letter-spacing:-.04em;color:#fff}
.biq-hero h1 em{color:#c4b5fd}
.biq-hero .biq-intro{font-size:19px;line-height:1.65;color:#e0e7ff;max-width:46ch;margin:24px auto 0}
.biq-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:26px}
.biq-hero .biq-actions{justify-content:center}
.biq-hero .biq-button{background:#f59e0b;color:#20133d!important}
.biq-hero .biq-button:hover{background:#fbbf24}
.biq-hero .biq-secondary{background:#ffffff0b;border-color:#a5b4fc80;color:#fff}
.biq-hero .biq-secondary:hover{background:#ffffff15;border-color:#c7d2fe}
.biq-hero .biq-small{font-size:12px;line-height:1.6;color:#c7d2fe;margin-top:18px}.biq-hero-proof{width:min(720px,100%);padding:24px 26px;border:1px solid #a5b4fc55;border-radius:16px;background:#ffffff0b;color:#e0e7ff;box-shadow:0 18px 44px -30px #060318}.biq-hero-proof p{margin:0;font-size:17px;line-height:1.5}.biq-hero-proof-line{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 22px;margin-top:14px;font-size:12px;color:#c7d2fe}.biq-hero-proof-line span{display:inline-flex;align-items:center;gap:7px}.biq-hero-proof-line span:before{content:"";width:6px;height:6px;border-radius:999px;background:#f59e0b}
.biq-hero-art{display:grid;grid-template-columns:minmax(0,1fr) 128px;gap:22px;align-items:end;position:relative;margin:0;padding:0 0 34px;width:min(720px,100%);min-width:0;line-height:0;transform:perspective(1400px) rotateX(var(--biq-tilt-x,0deg)) rotateY(var(--biq-tilt-y,0deg));transition:transform .25s cubic-bezier(.16,1,.3,1)}
.biq-hero-browser{min-width:0;border:1px solid #c4b5fd80;border-radius:12px;overflow:hidden;background:#f7f8fc;box-shadow:0 22px 60px -32px #060318}
.biq-browser-bar{display:flex;align-items:center;gap:8px;min-height:30px;padding:6px 10px;background:#eeedf7;color:#45426f;font-size:10px;line-height:1.4;text-align:left}
.biq-browser-bar img{display:block;width:16px;height:16px;object-fit:contain}
.biq-browser-bar>span:last-child{margin-left:auto}
.biq-hero-browser>img{display:block;width:100%;height:auto;object-fit:contain}
.biq-hero-phone{position:relative;min-width:0;padding:4px;border:1px solid #b8b0e0;border-radius:20px;background:#17112d;box-shadow:0 18px 40px -22px #060318}
.biq-hero-phone>img{display:block;width:100%;height:auto;object-fit:contain;border-radius:15px}
.biq-hero-art figcaption{position:absolute;inset:auto 0 0;font-size:12px;line-height:1.6;color:#c7d2fe;text-align:center}
.biq-portal-section{padding:64px 0 20px;scroll-margin-top:32px}
.biq-portal-heading{display:flex;align-items:end;justify-content:space-between;gap:24px;margin-bottom:28px}
.biq-portal-heading h2{font-size:clamp(28px,3vw,40px);letter-spacing:-.035em}.biq-portal-heading p{font-size:15px;max-width:34ch;text-align:right}
.biq-portals{display:grid;grid-template-columns:1.06fr 1fr;gap:16px}
.biq-portal-entry{position:relative;display:grid;grid-template-columns:44px minmax(0,1fr);gap:8px 16px;align-content:center;min-width:0;padding:26px 28px;border:1px solid var(--line,#e4e7f0);border-radius:18px;background:var(--surface,#fff);transition:background .2s,border-color .2s,box-shadow .2s}
.biq-portal-entry:hover{border-color:#a5b4fc;background:var(--surface-2,#f1f3f9);box-shadow:0 14px 32px -28px #1e1b4b66}
.biq-portal-icon{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;background:#eeecff;color:#4f46e5;grid-column:1;grid-row:1/span 2}
.biq-portal-icon svg{width:25px;height:25px}.biq-portal-copy{grid-column:2;min-width:0}
.biq-portal-copy h3{font-size:22px;letter-spacing:-.025em;margin-bottom:7px}.biq-portal-copy p{font-size:14px;line-height:1.6}
.biq-portal-action{grid-column:2;display:inline-flex;align-items:center;gap:12px;font-size:13px;font-weight:600;color:var(--color-brand-700,#4338ca);padding-top:6px;width:fit-content}
.biq-portal-action svg{width:18px;height:18px;flex-shrink:0;transition:transform .2s}.biq-portal-entry:hover .biq-portal-action svg{transform:translateX(4px)}
.biq-portal-entry--broker{grid-column:1;grid-row:1/span 2;grid-template-rows:auto 1fr auto;align-content:stretch;gap:22px;padding:32px;background:#1e1b4b;color:#fff;border-color:#3b336e;overflow:hidden;isolation:isolate}
.biq-portal-entry--broker:before{content:'';position:absolute;right:0;bottom:0;width:80%;height:100%;background:url('/product/brokeriq-property-workspace-v2.webp') center bottom/cover no-repeat;opacity:.13;z-index:-1;pointer-events:none}
.biq-portal-entry--broker:hover{background:#252052;border-color:#a78bfa}
.biq-portal-entry--broker .biq-portal-icon{grid-row:1;background:#ffffff12;color:#c4b5fd}
.biq-portal-entry--broker .biq-portal-copy{grid-column:1/-1;align-self:end}.biq-portal-entry--broker h3{color:#fff;font-size:32px;max-width:16ch;margin-bottom:12px}.biq-portal-entry--broker p{color:#e0e7ff;font-size:16px;max-width:28ch}
.biq-portal-entry--broker .biq-portal-action{grid-column:1/-1;color:#fff;gap:24px;padding:12px 0 0}
.biq-portal-entry--user{grid-column:2;grid-row:1}.biq-portal-entry--owner{grid-column:2;grid-row:2}
.biq-portal-entry--android{grid-column:1/-1;grid-template-columns:44px minmax(0,1fr) auto;background:var(--color-brand-50,#eef2ff);padding-block:22px}
.biq-portal-entry--android .biq-portal-icon{grid-row:1;background:var(--surface,#fff)}.biq-portal-entry--android .biq-portal-action{grid-column:3;grid-row:1;padding:12px 18px;background:#4f46e5;color:#fff;border-radius:9px;align-self:center;min-height:44px}
.dark .biq-portal-entry--android{background:#252045}.dark .biq-portal-icon{background:#302758;color:#c4b5fd}.dark .biq-portal-action{color:#c7d2fe}
.biq-release-info{font-size:12px;color:#e0e7ff}.biq-release-info dl{display:grid;gap:12px;margin:0 0 18px}.biq-release-info dd{margin:3px 0 0}.biq-release-updated{font-size:11px;line-height:1.5}
.biq-build-updates{display:flex;flex-wrap:wrap;gap:12px 32px;margin:18px 0 0;color:var(--muted,#475569);font-size:12px;line-height:1.6;font-variant-numeric:tabular-nums}.biq-build-updates>div{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;min-width:0}.biq-build-updates dt{font-weight:600}.biq-build-updates dd{margin:0}.biq-build-updates .biq-release-updated{font-size:12px}
.biq-section{padding-block:76px;scroll-margin-top:28px}
.biq-section-heading{display:flex;justify-content:space-between;align-items:end;gap:40px;margin-bottom:36px}
.biq-section h2{font-size:clamp(30px,3vw,44px);max-width:22ch}
.biq-section-heading>p{max-width:38ch;font-size:16px}
.biq-workflow-composition{display:grid;grid-template-columns:1fr 1fr;gap:64px;align-items:center}
.biq-workflow-scene{position:sticky;top:32px;margin:0;background:#1e1b4b;border-radius:18px;overflow:hidden;min-width:0}
.biq-workflow-scene img{display:block;width:100%;height:auto;object-fit:contain;transform:translateY(calc((var(--biq-scene-progress,.5) - .5)*-12px)) scale(1.025)}
.biq-workflow-scene figcaption{padding:4px 24px 22px;font-size:12px;color:#e0e7ff}
.biq-workflows{display:grid;gap:0}
.biq-workflows article{padding:22px 0;border-bottom:1px solid var(--line,#e4e7f0);min-width:0}
.biq-workflows article:first-child{padding-top:0}.biq-workflows article:last-child{border:0;padding-bottom:0}
.biq-workflows h3{font-size:21px;margin-bottom:10px}.biq-workflows p{font-size:16px}
.biq-capabilities{display:grid;grid-template-columns:1fr 1fr;gap:0 48px}
.biq-capabilities article{position:relative;min-width:0;padding:24px 28px 24px 0;border-bottom:1px solid var(--line,#e4e7f0)}
.biq-capabilities h3{font-size:19px;letter-spacing:-.02em;margin-bottom:10px}
.biq-capabilities p{font-size:15px;max-width:52ch}.biq-capabilities article>span{position:absolute;top:24px;right:0;color:var(--color-brand-600,#4f46e5)}
.biq-landing .biq-setup-note{font-size:13px;margin-top:22px;max-width:80ch}
.biq-mobile{display:grid;grid-template-columns:1.1fr 1fr;gap:70px;align-items:center;padding:44px;background:#1e1b4b;color:#fff;border-radius:20px;margin-block:16px 30px}
.biq-mobile :is(h2,h3){color:#fff}.biq-mobile h2{margin-bottom:20px}.biq-mobile>div>p{max-width:48ch;color:#e0e7ff}
.biq-mobile .biq-button{background:#f59e0b;color:#20133d!important}
.biq-mobile .biq-secondary{background:transparent;border-color:#818cf8;color:#fff}
.biq-android-details{min-width:0;padding-left:36px;border-left:1px solid #6a6290}
.biq-android-details h3{font-size:21px;margin-bottom:16px}.biq-android-details p{font-size:15px;margin-bottom:16px;color:#e0e7ff}
.biq-android-details a{font-weight:600;text-decoration:underline}.biq-android-details summary{cursor:pointer;min-height:44px;font-size:13px;display:flex;align-items:center}
.biq-android-details code{display:block;overflow-wrap:anywhere;font-size:11px;margin-top:8px}
.biq-tour{border:1px solid var(--line,#e4e7f0);border-radius:12px;overflow:hidden;background:var(--surface,#fff)}
.biq-tour-tabs{display:flex;overflow-x:auto;gap:8px;padding:12px 16px;border-bottom:1px solid var(--line,#e4e7f0)}
.biq-tour button{font-family:inherit;cursor:pointer;font-size:14px;line-height:1.5;font-weight:500;color:var(--muted,#475569);border:0;background:transparent;border-radius:7px}
.biq-tour-tabs button{white-space:nowrap;padding:10px 16px;min-height:44px}.biq-tour-tabs button[aria-selected=true]{color:var(--color-brand-700,#4338ca);background:var(--color-brand-50,#eef2ff)}
.dark .biq-tour-tabs button[aria-selected=true]{color:#c7d2fe;background:#232b43}
.biq-tour-panel{display:grid;grid-template-columns:minmax(0,1fr) 260px;min-width:0}
.biq-tour-stage{padding:20px;background:var(--surface-2,#f1f3f9);min-width:0;display:grid;align-items:center;min-height:420px}
.biq-tour-stage a{display:block;min-width:0}.biq-tour-stage img{display:block;width:100%;height:auto;max-height:500px;object-fit:contain;border-radius:6px}
.biq-tour-stage--mobile img{height:480px;width:auto;max-width:100%;margin-inline:auto}
.biq-tour-stage img{animation:biq-tour-arrive .32s cubic-bezier(.16,1,.3,1)}
@keyframes biq-tour-arrive{from{opacity:.75;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}
.biq-tour-controls{display:flex;flex-direction:column;gap:18px;padding:24px;min-width:0}
.biq-tour-controls h3{font-size:20px;margin-bottom:10px}.biq-tour-controls p{font-size:14px}
.biq-tour-screens{display:grid;gap:8px}.biq-tour-screens button{display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;border:1px solid var(--line,#e4e7f0);padding:12px;min-height:48px}
.biq-tour-screens button[aria-pressed=true]{color:var(--fg,#0f172a);border-color:#818cf8;background:var(--surface-2,#f1f3f9)}
.biq-tour-controls .biq-tour-caption{font-size:12px;margin-top:auto}.biq-tour-open{font-size:13px;font-weight:600;color:var(--color-brand-700,#4338ca)!important}.dark .biq-tour-open{color:#c7d2fe!important}

.biq-section:has(.biq-tour){background:var(--surface,#fff);padding:42px;border:1px solid var(--line,#e4e7f0);border-radius:24px;margin-block:16px}
@media(max-width:900px){.biq-section:has(.biq-tour){padding:28px}.biq-tour-panel{grid-template-columns:1fr}.biq-tour-stage{min-height:0}.biq-tour-controls{gap:14px}.biq-tour-screens{display:flex;flex-wrap:wrap}.biq-tour-screens button{flex:1;min-width:150px}}
@media(max-width:600px){.biq-section:has(.biq-tour){padding:22px 14px;border-radius:16px}.biq-tour-tabs{display:grid;grid-template-columns:1fr 1fr;padding:8px;gap:4px}.biq-tour-tabs button{font-size:12px;white-space:normal;padding:10px 8px}.biq-tour-stage{padding:8px}.biq-tour-stage--mobile img{height:390px}.biq-tour-controls{padding:18px}.biq-tour-screens{display:grid}.biq-tour-screens button{font-size:13px;min-width:0}}
@media(prefers-reduced-motion:reduce){.biq-tour-stage img{animation:none}}

.biq-support-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:32px}
.biq-support-grid article{padding-top:24px;border-top:1px solid var(--line,#e4e7f0);min-width:0}
.biq-support-grid h3{font-size:21px;margin-bottom:12px}.biq-support-grid p{font-size:15px;margin-bottom:16px}
.biq-support-grid a{display:inline-flex;align-items:center;min-height:44px;font-size:14px;font-weight:600;color:var(--color-brand-700,#4338ca)}.dark .biq-support-grid a{color:#c7d2fe}
.biq-faq-section{padding-top:48px;max-width:960px;margin-inline:auto}.biq-faq-section .biq-section-heading{display:block;text-align:center}.biq-faq-section h2{max-width:none}.biq-faq{width:100%}.biq-faq details{border-bottom:1px solid var(--line,#e4e7f0)}
.biq-faq summary{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:22px 0;cursor:pointer;font-size:18px;font-weight:500;list-style:none}
.biq-faq summary::-webkit-details-marker{display:none}.biq-faq summary span{color:#4f46e5;font-size:22px;transition:transform .2s}.biq-faq details[open] summary span{transform:rotate(45deg)}
.biq-faq details p{padding-bottom:24px;max-width:75ch;font-size:16px}
.biq-cta{display:flex;justify-content:space-between;align-items:center;gap:32px;border-top:1px solid var(--line,#e4e7f0);padding:42px 0 64px}
.biq-cta h2{font-size:clamp(26px,2.5vw,36px);max-width:20ch}.biq-cta .biq-actions{margin:0}
.biq-footer{position:relative;isolation:isolate;overflow:hidden;background:#1b1746;color:#fff;padding:52px 0 22px}
.biq-footer-scene{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center bottom;z-index:-2;pointer-events:none;transform:translateY(calc((var(--biq-scene-progress,.5) - .5)*-16px)) scale(1.04)}
.biq-footer:before{content:'';position:absolute;inset:0;background:linear-gradient(180deg,#1b1746e8 0%,#1b1746b8 45%,#1b174675 100%);z-index:-1;pointer-events:none}
@media(max-width:600px){.biq-footer-scene{inset:auto 0 0;height:300px;object-position:70% bottom}.biq-footer:before{background:linear-gradient(180deg,#1b1746 0%,#1b1746ed 60%,#1b17464d 100%)}}
.biq-footer-top{display:grid;grid-template-columns:minmax(0,1.6fr) repeat(3,minmax(0,1fr));gap:48px}
.biq-footer-brand{min-width:0}.biq-footer-brand>.biq-logo{font-size:26px;margin-bottom:18px}
.biq-footer-brand>p{color:#e0e7ff;font-size:15px}.biq-footer-brand>.biq-footer-description{font-size:13px;line-height:1.8;margin-top:8px;color:#c7d2fe}
.biq-footer-contact{display:grid;align-content:start;gap:6px;margin-top:18px;font-size:13px;overflow-wrap:anywhere}
.biq-footer-contact>a{display:flex;align-items:center;min-height:32px;width:fit-content;color:#e0e7ff}.biq-footer-contact p{font-size:12px;color:#c7d2fe;max-width:32ch}
.biq-footer nav{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;font-size:13px}
.biq-footer nav strong{font-size:14px;font-weight:600;margin:6px 0 14px}
.biq-footer nav a{display:flex;align-items:center;min-height:36px;color:#d6d9ff;overflow-wrap:anywhere}
.biq-footer :is(nav,.biq-footer-contact) a:hover{color:#fff;text-decoration:underline}
.biq-footer-bottom{display:flex;align-items:center;justify-content:space-between;gap:24px;border-top:1px solid #736c9b66;padding-top:20px;margin-top:38px;font-size:11px;line-height:1.7;color:#c7d2fe}
.biq-footer-bottom>span:last-child{text-align:right;max-width:75ch}
.biq-scroll-progress{position:fixed;top:0;left:0;width:100%;height:2px;transform:scaleX(var(--biq-progress,0));transform-origin:left;background:#a78bfa;z-index:30;pointer-events:none}
.biq-landing [data-biq-ready]{transition:opacity .7s cubic-bezier(.16,1,.3,1),transform .7s cubic-bezier(.16,1,.3,1),clip-path .7s cubic-bezier(.16,1,.3,1);transition-delay:calc(var(--biq-delay,0)*60ms)}
.biq-landing [data-biq-delay="1"]{--biq-delay:1}.biq-landing [data-biq-delay="2"]{--biq-delay:2}.biq-landing [data-biq-delay="3"]{--biq-delay:3}
.biq-landing [data-biq-ready]:not([data-biq-visible]){opacity:.92;transform:translateY(20px)}
.biq-landing [data-biq-reveal="heading"][data-biq-ready]:not([data-biq-visible]){clip-path:inset(0 0 6% 0);transform:translateY(24px)}
.biq-landing [data-biq-reveal="surface"][data-biq-ready]:not([data-biq-visible]){clip-path:inset(0 0 3% 0 round 16px);transform:translateY(26px)}
.biq-landing [data-biq-ready][data-biq-visible]{clip-path:inset(0 0 0 0 round 0px)}
@media(max-width:1100px){
 .biq-nav>nav{gap:14px}.biq-nav>nav>a:not(.biq-button){display:none}.biq-mobile-menu{display:block;position:relative}
 .biq-mobile-menu summary{display:grid;place-items:center;cursor:pointer;width:44px;height:44px;list-style:none;border:1px solid var(--line,#e4e7f0);border-radius:8px}
 .biq-mobile-menu summary::-webkit-details-marker{display:none}.biq-mobile-menu summary svg{width:22px;height:22px}
 .biq-mobile-menu nav{position:absolute;right:0;top:54px;width:min(280px,calc(100vw - 64px));display:grid;background:var(--surface,#fff);border:1px solid var(--line,#e4e7f0);border-radius:12px;padding:10px;box-shadow:0 16px 36px -18px #08051f66}
 .biq-mobile-menu nav a{display:flex;align-items:center;min-height:44px;padding:8px 12px;font-size:14px;border-radius:6px}.biq-mobile-menu nav a:hover{background:var(--surface-2,#f1f3f9)}
 .biq-nav>nav{margin-left:auto}.biq-workflow-composition{gap:36px}.biq-footer-top{gap:28px}.biq-mobile{gap:36px;padding:36px}
}
@media(max-width:800px){
 .biq-wrap{width:calc(100% - 40px)}.biq-hero{padding-top:136px;gap:34px}.biq-hero h1{font-size:58px}
 .biq-section{padding-block:52px}.biq-section-heading{display:block;margin-bottom:28px}.biq-section-heading>p{margin-top:16px}
 .biq-workflow-composition{grid-template-columns:1fr;gap:28px}.biq-workflow-scene{position:static;max-width:560px}.biq-workflows{grid-template-columns:1fr 1fr;gap:24px}.biq-workflows article{padding:0 0 20px!important;border-bottom:1px solid var(--line,#e4e7f0)!important}
 .biq-capabilities{gap:0 28px}.biq-mobile{grid-template-columns:1fr;gap:30px}.biq-android-details{border-left:0;padding-left:0;padding-top:24px;border-top:1px solid #6a6290}
 .biq-support-grid{grid-template-columns:1fr;gap:24px}.biq-cta{align-items:flex-start;flex-direction:column;gap:24px;padding-bottom:44px}
 .biq-footer-top{grid-template-columns:repeat(3,minmax(0,1fr));gap:28px}.biq-footer-brand{grid-column:1/-1}.biq-footer-bottom{align-items:flex-start;flex-direction:column;gap:10px}.biq-footer-bottom>span:last-child{text-align:left}
}
@media(max-width:600px){
 .biq-wrap{width:calc(100% - 32px)}.biq-nav{height:64px;top:12px;padding:0 12px;gap:8px;border-radius:12px}.biq-logo{font-size:21px;gap:6px}.biq-logo>span{margin-left:-6px}.biq-logo img{width:30px;height:30px}
 .biq-nav>nav{gap:4px}.biq-nav>nav>.biq-button{display:none}.biq-preferences{gap:0}.biq-preferences button{width:34px;height:40px;padding:6px}.biq-preferences button>span{display:none}
 .biq-mobile-menu summary{width:40px;height:40px}.biq-hero{padding:116px 0 34px;gap:28px}.biq-hero h1{font-size:43px;line-height:1.1}.biq-hero .biq-intro{font-size:16px;margin-top:18px;max-width:32ch}
 .biq-hero .biq-actions{gap:10px;margin-top:22px}.biq-hero .biq-button,.biq-hero .biq-secondary{font-size:13px;padding:12px 16px;min-height:46px}.biq-hero .biq-small{font-size:11px;margin-top:16px}
 .biq-hero-art{grid-template-columns:minmax(0,1fr) 82px;gap:12px;padding-bottom:28px}.biq-browser-bar{font-size:7px;min-height:22px;gap:4px;padding:4px 6px}.biq-browser-bar img{width:12px;height:12px}.biq-browser-bar>span:last-child{display:none}
 .biq-hero-browser{border-radius:7px}.biq-hero-phone{padding:3px;border-radius:13px}.biq-hero-phone>img{border-radius:9px}.biq-hero-art figcaption{font-size:10px}
 .biq-section{padding-block:40px}.biq-section h2{font-size:29px}.biq-section-heading>p{font-size:15px}.biq-workflows{grid-template-columns:1fr;gap:0}.biq-workflows article{padding:20px 0!important}.biq-workflows h3{font-size:19px}.biq-workflows p{font-size:15px}
 .biq-workflow-scene figcaption{padding:6px 18px 18px;font-size:11px}
 .biq-capabilities{grid-template-columns:1fr}.biq-capabilities article{padding-block:20px}.biq-capabilities h3{font-size:18px}.biq-mobile{padding:24px;gap:28px}.biq-mobile .biq-actions{gap:10px}.biq-mobile .biq-button,.biq-mobile .biq-secondary{font-size:13px;padding-inline:14px}
 .biq-faq summary{font-size:16px;padding-block:20px}.biq-faq details p{font-size:15px}.biq-cta h2{font-size:28px}.biq-cta .biq-actions{gap:10px}.biq-cta .biq-button,.biq-cta .biq-secondary{font-size:13px;padding-inline:14px}
 .biq-footer{padding:36px 0 20px}.biq-footer-top{grid-template-columns:1fr 1fr;gap:26px 20px}.biq-footer-brand{grid-column:1/-1}.biq-footer nav:last-child{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr}.biq-footer nav:last-child strong{grid-column:1/-1;margin-bottom:4px}
 .biq-footer nav a{min-height:44px;font-size:12px}.biq-footer nav strong{margin-bottom:6px}.biq-footer-bottom{margin-top:28px;font-size:10px;gap:10px}.biq-footer-contact>a{min-height:36px}
}
@media(max-width:600px){
.biq-portal-section{padding:36px 0 8px}.biq-portal-heading{display:block;margin-bottom:22px}.biq-portal-heading p{margin-top:10px;font-size:14px;text-align:left;max-width:34ch}
.biq-portals{grid-template-columns:1fr;gap:12px}.biq-portal-entry{grid-column:1;grid-row:auto;padding:22px;gap:8px 14px}.biq-portal-entry--broker{gap:20px;min-height:260px}
.biq-portal-copy h3{font-size:20px}.biq-portal-entry--broker h3{font-size:28px}.biq-portal-entry--broker p{font-size:15px}.biq-portal-action{font-size:12px}
.biq-portal-entry--android{grid-template-columns:44px minmax(0,1fr)}.biq-portal-entry--android .biq-portal-action{grid-column:2;grid-row:2;justify-self:start;padding:10px 14px}
.biq-faq-section .biq-section-heading{margin-bottom:24px}.biq-faq summary{gap:16px}.biq-faq summary span{flex-shrink:0}
}
@media(prefers-reduced-motion:reduce){.biq-landing [data-biq-ready]{transition:none;transform:none!important;opacity:1!important;clip-path:none!important}.biq-landing :is(a,button,summary span){transition:none}.biq-button:hover,.biq-secondary:hover,.biq-hero-art,.biq-hero-scene{transform:none!important}.biq-landing .biq-portal-entry:hover .biq-portal-action svg{transform:none!important}.biq-workflow-scene img,.biq-footer-scene{transform:none!important}}
.biq-footer .company-credit-link:hover{text-decoration:underline;color:#fff}
`;
