import { BRAND, BROKERIQ_COMPANY } from '@brokeriq/shared';
import { LandingMotion } from './landing-motion';
import { ProductTour } from './product-tour';

const workflows = [
  ['01', 'Organise inventory', 'Available, Survey and All Inventory, with folders and precise filters.'],
  ['02', 'Follow up with clients', 'Contacts, requirements and visits, connected to the client record.'],
  ['03', 'Capture and review', 'Scan documents or import a PDF. Review entries before accepting them.'],
  ['04', 'Keep your team aligned', 'Assignments, activity and connection status across Web and Android.'],
];
const capabilities = [
  ['Inventory and folders', 'Availability, sectors, budgets, dates and area filters.'],
  ['Capture and PDF review', 'Manual entry, document scanning and reviewed PDF registers.'],
  ['Contacts, requirements and visits', 'Client needs, follow-ups, pipeline stages and site visits.'],
  ['One Inbox, clear channels', 'WhatsApp, website chat, SMS and email in enabled channels.'],
  ['Private details and sharing', 'Permission-based details, photos, videos and property links.'],
  ['Teams, agents and KYC', 'Roles, assignments, verification and firm review.'],
  ['Owner and customer portals', 'Owner submissions, published rentals and customer enquiries.'],
];
const questions = [
  ['Which portal should I use?', 'Use the Broker Portal for firm operations, the Owner Portal for your properties and submissions, and the User Portal to explore published rentals.'],
  ['Can agents see every inventory detail?', 'Broker Admins choose Agent permissions and can grant property or sector access for a set duration, with optional detail updates. Export needs an explicit grant.'],
  ['How do I bring in inventory?', 'Use Add property, Survey, document capture or PDF Inventory. Review extracted records through the existing approval workflow.'],
  ['Where do I check messaging setup?', 'Your firm’s Settings and Connections show integration configuration and connection status. Access depends on your role.'],
  ['Do Web and Android use separate inventories?', 'Both connect to the same workspace and account permissions. Mobile provides native lists, forms and field-work controls.'],
];
const portalCards = [
  {
    key: 'user',
    title: 'User Portal',
    description: 'Find rentals and send enquiries.',
    action: 'Open User Portal',
    href: '/user',
    icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  },
  {
    key: 'broker',
    title: 'Broker Portal',
    description: 'Inventory, clients and your team.',
    action: 'Open Broker Portal',
    href: '/login?next=/broker',
    icon: 'M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12a23 23 0 0 0 18 0M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
  },
  {
    key: 'owner',
    title: 'Owner Portal',
    description: 'Properties and availability.',
    action: 'Open Owner Portal',
    href: '/owner',
    icon: 'm2 11 10-8 10 8M5 9v11h5v-6h4v6h5V9',
  },
  {
    key: 'android',
    title: 'Android App',
    description: 'Your workspace on the move.',
    action: 'Download App',
    href: '#android',
    icon: 'M6 11h12V8a6 6 0 0 0-12 0v3Zm0 0v8h12v-8M8 19v3m8-3v3M3 11v6m18-6v6M7 2l1 2m9-2-1 2M9 7h.01M15 7h.01',
  },
] as const;

function ReleaseTimestamp({ updatedAt }: { updatedAt?: string }) {
  if (!updatedAt) return null;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(updatedAt));
  return (
    <time className="biq-release-updated" dateTime={updatedAt}>
      {formatted} IST
    </time>
  );
}
export function BrokerIQLanding({
  apkUrl,
  checksum,
  contact,
  galleries = [],
  releaseUpdates,
  preferences,
}: {
  preferences?: React.ReactNode;
  apkUrl?: string;
  contact?: { email?: string; phone?: string; address?: string };
  checksum?: string;
  galleries?: { title: string; screenshots: { src: string; label: string; caption: string }[]; mobile?: boolean }[];
  releaseUpdates?: { user: string; broker: string; android: string };
}) {
  return (
    <div className="biq-landing" style={{ '--biq-brand': BRAND.primary, '--biq-accent': BRAND.accent } as React.CSSProperties}>
      <style>{styles}</style>
      <LandingMotion />
      <div className="biq-scroll-progress" aria-hidden="true" />
      <header className="biq-nav biq-wrap">
        <a className="biq-logo" data-no-i18n href="/" aria-label="BrokerIQ home">
          <img src="/icon.svg" alt="" width="38" height="38" />
          Broker<span>IQ</span>
        </a>
        <nav aria-label="Main navigation">
          <a href="#platform">Platform</a>
          <a href="#screenshots">Screenshots</a>
          <a href="/guides">User guides</a>
          <a href="/user">Find a property</a>
          <a href="/login?next=/broker" className="biq-button" aria-label="Broker workspace">
            <span className="biq-nav-cta-label">Open workspace</span>
          </a>
          {preferences && (
            <div className="biq-preferences" role="group" aria-label="Display preferences">
              {preferences}
            </div>
          )}
        </nav>
      </header>
      <main>
        <div className="biq-hero-canvas"><section className="biq-hero biq-wrap">
          <div className="biq-hero-copy" data-biq-reveal>
            <h1>
              Your brokerage,
              <br />
              <em>organised.</em>
            </h1>
            <p className="biq-intro">
              Inventory, leads and conversations, together on Web and Android.
            </p>
            <div className="biq-actions">
              <a className="biq-button" href="/login?next=/broker">Open workspace</a>
              <a className="biq-secondary" href="/user">Explore rentals</a>
            </div>
            <p className="biq-small">For Gurugram real estate · हिंदी & English</p>
          </div>
          <figure className="biq-hero-art" data-biq-reveal data-biq-delay="1">
            <div className="biq-hero-browser">
              <div className="biq-browser-bar"><img src="/icon.svg" width="18" height="18" alt="" /><span>BrokerIQ workspace</span><span>Web</span></div>
              <img src="/product/ui123-web-broker-inventory.webp" alt="BrokerIQ property entry in the Web workspace; private details concealed" width="1440" height="1000" fetchPriority="high" />
            </div>
            <div className="biq-hero-phone"><img src="/product/ui123-native-000-add-property.webp" alt="BrokerIQ native Android property form" width="720" height="1600" /></div>
            <figcaption>One workspace. Web and native Android.</figcaption>
          </figure>
        </section></div>
        <section className="biq-portals biq-wrap" aria-label="Choose your experience">
          {portalCards.map(({ key, title, description, action, href, icon }, index) => (
            <a
              key={key}
              className={`biq-portal-card biq-portal-card--${key}`}
              href={key === 'android' ? apkUrl || href : href}
              target={key === 'broker' ? '_blank' : undefined}
              rel={key === 'broker' ? 'noopener noreferrer' : undefined}
              data-biq-reveal
              data-biq-delay={index}
            >
              <div className="biq-portal-visual" aria-hidden="true">
                <span className="biq-portal-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d={icon} />
                  </svg>
                </span>
              </div>
              <h2>{title}</h2>
              <p>{description}</p>
              <span className="biq-portal-action">
                {action}
              </span>
            </a>
          ))}
        </section>
        {releaseUpdates && <div className="biq-release-info biq-wrap"><details><summary>Release information</summary><dl><div><dt>Web portals</dt><dd><ReleaseTimestamp updatedAt={releaseUpdates.broker} /></dd></div><div><dt>Android app</dt><dd><ReleaseTimestamp updatedAt={releaseUpdates.android} /></dd></div></dl></details></div>}
        <section id="platform" className="biq-section biq-wrap" tabIndex={-1}>
          <div className="biq-section-heading" data-biq-reveal>
            <div>
              <h2>
                A clearer working day.
              </h2>
            </div>
            <p>Find the record. Take the next step.</p>
          </div>
          <div className="biq-workflow-composition"><figure className="biq-workflow-scene"><img src="/product/brokeriq-property-workspace-v2.webp" alt="Conceptual architectural illustration, not a property listing" width="1440" height="960" loading="lazy" /><figcaption>Made for Gurugram property teams.</figcaption></figure><div className="biq-workflows">
            {workflows.map(([n, title, text], index) => (
              <article key={n} data-biq-reveal data-biq-delay={index}>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div></div>
        </section>
        <section id="screenshots" className="biq-section biq-wrap" aria-labelledby="screenshots-title">
          <div className="biq-section-heading">
            <div>
              <h2 id="screenshots-title">
                See BrokerIQ <em>at work.</em>
              </h2>
            </div>
            <p>Explore the actual interface. Private details are concealed.</p>
          </div>
          <ProductTour galleries={galleries} />
        </section>
        <section className="biq-section biq-wrap" aria-labelledby="capabilities-title">
          <div className="biq-section-heading"><div><h2 id="capabilities-title">The tools behind your day.</h2></div>
            <p>Connected workflows for your firm.</p></div>
          <div className="biq-capabilities">
            {capabilities.map(([title, text]) => <article key={title}><h3>{title}</h3><p>{text}</p><span aria-hidden="true">↗</span></article>)}
          </div>
          <p className="biq-setup-note">Features follow your firm’s enabled modules, permissions and connections.</p>
        </section>
        <section id="android" className="biq-section biq-wrap biq-mobile" tabIndex={-1}>
          <div data-biq-reveal>
            <h2>
              Built for the field.
            </h2>
            <p>Search inventory, capture documents and follow up on the go. Saved broker drafts stay on your device offline.</p>
            <div className="biq-actions">
              {apkUrl && (
                <a href={apkUrl} className="biq-button" download>
                  Download Android
                </a>
              )}
              <a href="/user" className="biq-secondary">
                Open User Portal
              </a>
            </div>
          </div>
          <div className="biq-android-details">
            <h3>Install or update</h3>
            <p>Download the signed Android app, then open it and sign in with your existing account. Keep the installed app in place when upgrading.</p>
            <p>
              <a href="/guides">Read the broker setup guide</a>
            </p>
            {checksum && (
              <details>
                <summary>Verify the APK checksum</summary>
                <code>{checksum}</code>
              </details>
            )}
          </div>
        </section>
        <section id="support" className="biq-section biq-wrap" aria-labelledby="support-title">
          <div className="biq-section-heading">
            <div>
              <h2 id="support-title">
                Help when you need it.
              </h2>
            </div>
            <p>
              Hindi and English guides, account help and support.
            </p>
          </div>
          <div className="biq-support-grid">
            <article>
              <h3>Learn the workspace</h3>
              <p>Sign-in, leads, inventory, Inbox and administration.</p>
              <a href="/guides">Open user guides</a>
            </article>
            <article>
              <h3>Get help</h3>
              <p>Help with your account, listing or firm setup.</p>
              <a href="/help">Help centre</a> <a href="/contact">Contact</a>
            </article>
            <article>
              <h3>Your data and account</h3>
              <p>Read the policies and learn how to request account deletion.</p>
              <a href="/p/terms">Terms</a> · <a href="/p/privacy">Privacy</a> · <a href="/account-deletion">Account deletion</a>
            </article>
          </div>
        </section>
        <section className="biq-section biq-wrap" aria-labelledby="faq-title">
          <div className="biq-section-heading"><h2 id="faq-title">A few useful answers.</h2></div>
          <div className="biq-faq">{questions.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div>
        </section>
        <section className="biq-wrap">
          <div className="biq-cta" data-biq-reveal>
            <h2>
              Ready for your next step?
            </h2>
            <div className="biq-actions">
              <a href="/user" className="biq-button">
                Find a rental
              </a>
              <a href="/login?next=/broker" className="biq-secondary">
                Open your workspace
              </a>
            </div>
          </div>
        </section>
      </main>
      <footer className="biq-footer">
        <div className="biq-wrap">
          <div className="biq-footer-top">
            <div data-biq-reveal>
              <a className="biq-logo" data-no-i18n href="/">
                <img src="/icon.svg" alt="" width="38" height="38" />
                Broker<span>IQ</span>
              </a>
              <p>
                Your property workspace.
              </p>
            </div>
            <nav aria-label="Footer portals" data-biq-reveal data-biq-delay="1">
              <strong>Explore</strong>
              <a href="/user">User Portal</a>
              <a href="/login?next=/broker">Broker Portal</a>
              <a href="/owner">Owner Portal</a>
              <a href="/login?next=/admin">Admin Login</a>
              {apkUrl && (
                <a href={apkUrl} download>
                  Android App
                </a>
              )}
            </nav>
            <nav aria-label="Footer information" data-biq-reveal data-biq-delay="2">
              <strong>Information</strong>
              <a href="/guides">User guides</a>
              <a href="/help">Help & support</a>
              <a href="/contact">Contact</a>
              {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
              {contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}
              <a href="/p/privacy">Privacy policy</a>
              <a href="/p/terms">Terms of use</a>
              <a href="/account-deletion">Account deletion</a>
            </nav>
          </div>
          <div className="biq-wordmark" aria-hidden="true" data-biq-reveal>
            <span className="biq-wordmark-text">
              <span className="biq-wordmark-name">Broker</span>
              <span className="biq-wordmark-iq">IQ</span>
              <span className="biq-wordmark-dot">↗</span>
            </span>
          </div>
          <div className="biq-footer-bottom">
            <span>© {new Date().getFullYear()} BrokerIQ</span>
            <span>
              {BROKERIQ_COMPANY.name} · CIN {BROKERIQ_COMPANY.cin}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
const styles = `
.biq-landing{background:var(--bg,#f7f8fc);color:var(--fg,#0f172a);font-family:var(--font-inter),var(--font-deva),sans-serif;line-height:1.6;overflow:clip}
.biq-landing em{font-style:normal;color:inherit}.biq-landing *{box-sizing:border-box}.biq-landing a{color:inherit;text-decoration:none}
.biq-landing :is(a,button,summary):focus-visible{outline:3px solid #818cf8;outline-offset:4px}
.biq-landing h1,.biq-landing h2,.biq-landing h3{font-weight:500;line-height:1.2;letter-spacing:-.03em;margin:0;font-family:inherit}
.biq-landing p{font-size:17px;line-height:1.65;margin:0;color:var(--muted,#475569)}
.biq-wrap{width:min(1280px,calc(100% - 80px));margin-inline:auto}
.biq-nav{height:80px;display:flex;align-items:center;justify-content:space-between;gap:24px}
.biq-logo{display:inline-flex;align-items:center;gap:8px;white-space:nowrap;font-size:24px;font-weight:600;letter-spacing:-1px}.biq-logo>span{color:var(--biq-accent);margin-left:-8px}
.biq-nav nav{display:flex;align-items:center;gap:26px;font-size:14px;font-weight:500}.biq-nav nav>a:not(.biq-button){padding-block:12px}.biq-nav nav>a:hover{color:var(--color-brand-700,#4338ca)}
.biq-preferences{display:flex;align-items:center;gap:4px;flex-shrink:0}
.biq-button,.biq-secondary{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:46px;padding:11px 18px;border:1px solid transparent;border-radius:8px;font-size:14px;line-height:1.4;font-weight:600;transition:background .18s,border-color .18s}
.biq-button{background:#4f46e5;color:white!important}.biq-button:hover{background:#4338ca}
.biq-secondary{background:var(--surface,#fff);border-color:var(--line,#e4e7f0)}.biq-secondary:hover{border-color:#818cf8}
.biq-hero{display:grid;grid-template-columns:1fr 1.07fr;align-items:center;gap:48px;padding:32px 36px;margin-top:12px;border-radius:16px;background:#1e1b4b;color:#fff}
.biq-hero-copy{min-width:0}.biq-hero h1{font-size:clamp(36px,3.5vw,50px);line-height:1.14;letter-spacing:-.035em;margin-bottom:20px}.biq-hero em{font-style:normal;color:inherit}
.biq-hero .biq-intro{font-size:18px;line-height:1.65;color:#e0e7ff;max-width:43ch}
.biq-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:24px}
.biq-hero .biq-secondary{background:transparent;border-color:#818cf8;color:#fff}.biq-hero .biq-secondary:hover{background:#312e81}
.biq-hero .biq-small{font-size:13px;line-height:1.5;color:#c7d2fe;margin-top:18px}
.biq-hero-art{margin:0;min-width:0;overflow:hidden;border-radius:10px;line-height:0}.biq-hero-art>img{display:block;width:100%;height:330px;object-fit:cover;object-position:center}
.biq-portals{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;margin-top:24px;background:var(--surface,#fff);border:1px solid var(--line,#e4e7f0);border-radius:12px;overflow:hidden}
.biq-portal-card{position:relative;display:grid;grid-template-columns:32px 1fr;align-content:start;column-gap:12px;row-gap:8px;padding:20px;min-width:0;border-right:1px solid var(--line,#e4e7f0);transition:background .18s}
.biq-portal-card:last-child{border:0}.biq-portal-card:hover{background:var(--surface-2,#f1f3f9)}
.biq-portal-visual{grid-column:1;grid-row:1}.biq-portal-icon{display:grid;place-items:center;width:30px;height:30px;color:var(--color-brand-700,#4338ca)}.dark .biq-portal-icon{color:#a5b4fc}.biq-portal-icon svg{width:24px;height:24px}
.biq-portal-card h2{font-size:18px;align-self:center;letter-spacing:-.02em}.biq-portal-card p{grid-column:1/-1;font-size:14px;line-height:1.5;min-height:42px}
.biq-portal-action{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;font-weight:600;color:var(--color-brand-700,#4338ca);padding-top:6px}.dark .biq-portal-action{color:#a5b4fc}
.biq-release-updated{grid-column:1/-1;font-size:10px;line-height:1.4;color:var(--subtle,#64748b)}
.biq-section{padding-block:52px;scroll-margin-top:24px}.biq-section-heading{display:flex;justify-content:space-between;align-items:end;gap:40px;margin-bottom:24px}.biq-section h2{font-size:clamp(27px,2.4vw,36px)}.biq-section-heading>p{max-width:38ch;font-size:16px}
.biq-workflows{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px}.biq-workflows article{border-top:1px solid var(--line,#e4e7f0);padding-top:20px;min-width:0}.biq-workflows h3{font-size:19px;margin-bottom:10px}.biq-workflows p{font-size:16px}
.biq-capabilities article{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr) 20px;gap:28px;align-items:center;padding:18px 0;border-bottom:1px solid var(--line,#e4e7f0)}.biq-capabilities h3{font-size:18px;letter-spacing:-.02em}.biq-capabilities p{font-size:16px}.biq-capabilities article>span{color:var(--color-brand-600,#4f46e5)}
.biq-landing .biq-setup-note{font-size:13px;margin-top:18px;max-width:80ch}
.biq-mobile{display:grid;grid-template-columns:1.1fr 1fr;gap:70px;align-items:center;border-block:1px solid var(--line,#e4e7f0)}.biq-mobile h2{margin-bottom:18px}.biq-mobile em{font-style:normal;color:inherit}.biq-mobile>div>p{max-width:48ch}
.biq-android-details{padding:24px;border-radius:10px;background:var(--surface-2,#f1f3f9)}.biq-android-details h3{font-size:20px;margin-bottom:12px}.biq-android-details p{font-size:16px;margin-bottom:14px}.biq-android-details a{font-weight:600;color:var(--color-brand-700,#4338ca)}.dark .biq-android-details a{color:#c7d2fe}.biq-android-details summary{cursor:pointer;font-size:13px}.biq-android-details code{display:block;overflow-wrap:anywhere;font-size:11px;margin-top:8px}
.biq-tour{border:1px solid var(--line,#e4e7f0);border-radius:12px;overflow:hidden;background:var(--surface,#fff)}.biq-tour-tabs{display:flex;overflow-x:auto;gap:8px;padding:12px 16px;border-bottom:1px solid var(--line,#e4e7f0)}
.biq-tour button{font-family:inherit;cursor:pointer;font-size:14px;line-height:1.5;font-weight:500;color:var(--muted,#475569);border:0;background:transparent;border-radius:7px}.biq-tour-tabs button{white-space:nowrap;padding:10px 16px;min-height:44px}.biq-tour-tabs button[aria-selected=true]{color:var(--color-brand-700,#4338ca);background:var(--color-brand-50,#eef2ff)}.dark .biq-tour-tabs button[aria-selected=true]{color:#c7d2fe;background:#232b43}
.biq-tour-panel{display:grid;grid-template-columns:minmax(0,1fr) 280px;min-width:0}.biq-tour-stage{padding:20px;background:var(--surface-2,#f1f3f9);min-width:0;display:grid;align-items:center;min-height:440px}.biq-tour-stage a{display:block;min-width:0}.biq-tour-stage img{display:block;width:100%;height:auto;max-height:500px;object-fit:contain;border-radius:6px;border:1px solid var(--line,#e4e7f0)}.biq-tour-stage--mobile img{height:480px;width:auto;max-width:100%;margin-inline:auto}
.biq-tour-controls{display:flex;flex-direction:column;gap:18px;padding:24px;min-width:0}.biq-tour-controls h3{font-size:20px;margin-bottom:8px}.biq-tour-controls p{font-size:14px}.biq-tour-screens{display:grid;gap:8px}.biq-tour-screens button{display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;border:1px solid var(--line,#e4e7f0);padding:12px;min-height:48px}.biq-tour-screens button[aria-pressed=true]{color:var(--fg,#0f172a);border-color:#818cf8;background:var(--surface-2,#f1f3f9)}.biq-tour-controls .biq-tour-caption{font-size:12px;margin-top:auto}.biq-tour-open{font-size:13px;font-weight:600;color:var(--color-brand-700,#4338ca)!important}.dark .biq-tour-open{color:#c7d2fe!important}
.biq-support-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px}.biq-support-grid article{border-top:1px solid var(--line,#e4e7f0);padding-top:20px}.biq-support-grid h3{font-size:20px;margin-bottom:10px}.biq-support-grid p{font-size:16px;margin-bottom:16px}.biq-support-grid a{display:inline-flex;align-items:center;min-height:44px;font-size:14px;font-weight:600;color:var(--color-brand-700,#4338ca)}.dark .biq-support-grid a{color:#c7d2fe}
.biq-faq{max-width:960px}.biq-faq details{border-bottom:1px solid var(--line,#e4e7f0)}.biq-faq summary{display:flex;align-items:center;justify-content:space-between;gap:20px;font-size:17px;font-weight:500;padding:18px 0;cursor:pointer;list-style:none}.biq-faq summary::-webkit-details-marker{display:none}.biq-faq summary span{color:var(--color-brand-600,#4f46e5)}.biq-faq details[open] summary span{transform:rotate(45deg)}.biq-faq details p{font-size:16px;max-width:75ch;margin-bottom:20px}
.biq-cta{display:flex;justify-content:space-between;align-items:center;gap:32px;padding:32px 36px;margin:12px 0 52px;border-radius:12px;background:#1e1b4b;color:#fff}.biq-cta h2{font-size:30px;max-width:20ch}.biq-cta .biq-actions{margin:0;flex-shrink:0}.biq-cta .biq-secondary{background:transparent;color:white;border-color:#818cf8}
.biq-footer{background:#1e1b4b;color:#eef2ff;padding-top:44px}.biq-footer-top{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:40px}.biq-footer .biq-logo{margin-bottom:14px}.biq-footer p{color:#c7d2fe;font-size:16px;max-width:28ch}.biq-footer nav{display:flex;flex-direction:column;align-items:start;gap:0;font-size:14px}.biq-footer nav strong{font-size:16px;font-weight:500;margin-bottom:12px}.biq-footer nav a{display:inline-flex;align-items:center;min-height:40px;color:#c7d2fe}.biq-footer nav a:hover{color:white}.biq-wordmark{font-size:clamp(48px,8vw,108px);line-height:1.1;letter-spacing:-.06em;font-weight:500;padding-block:32px}.biq-wordmark-iq{color:#f59e0b}.biq-wordmark-dot{display:none}.biq-footer-bottom{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;border-top:1px solid #3730a3;padding-block:20px;font-size:12px;color:#c7d2fe}
.biq-scroll-progress{display:none}
.biq-hero-art[data-biq-ready]{transition:clip-path .65s cubic-bezier(.16,1,.3,1)}.biq-hero-art[data-biq-ready]:not([data-biq-visible]){clip-path:inset(0 0 4% 0 round 10px)}.biq-hero-art[data-biq-visible]{clip-path:inset(0 round 10px)}
@media(min-width:1600px){.biq-hero h1{font-size:50px}}
@media(max-width:1100px){.biq-wrap{width:calc(100% - 48px)}.biq-nav nav{gap:16px}.biq-nav nav>a:not(.biq-button){display:none}.biq-hero{gap:28px;padding:28px}.biq-hero h1{font-size:40px}.biq-hero-art>img{height:310px}.biq-portal-card{padding:16px;grid-template-columns:26px 1fr;column-gap:8px}.biq-portal-card h2{font-size:16px}.biq-portal-card p{font-size:13px}.biq-workflows{grid-template-columns:repeat(2,minmax(0,1fr))}.biq-mobile{gap:36px}.biq-tour-panel{grid-template-columns:minmax(0,1fr) 240px}.biq-tour-controls{padding:20px}.biq-tour-stage{padding:12px;min-height:360px}.biq-tour-stage--mobile img{height:420px}.biq-cta{flex-wrap:wrap}.biq-cta h2{max-width:none}}
@media(max-width:800px){.biq-hero{grid-template-columns:1fr 1fr;gap:24px;padding:28px 24px}.biq-hero h1{font-size:34px}.biq-hero .biq-intro{font-size:17px}.biq-hero-art>img{height:310px;object-position:45% center}.biq-hero .biq-small{font-size:12px}.biq-hero .biq-actions{gap:10px}.biq-hero .biq-button,.biq-hero .biq-secondary{font-size:13px;padding-inline:13px}.biq-portals{grid-template-columns:repeat(2,minmax(0,1fr))}.biq-portal-card:nth-child(2){border-right:0}.biq-portal-card:nth-child(-n+2){border-bottom:1px solid var(--line,#e4e7f0)}.biq-portal-card p{min-height:0;font-size:14px}.biq-portal-card h2{font-size:18px}.biq-mobile{grid-template-columns:1fr}.biq-section-heading{display:block}.biq-section-heading>p{margin-top:12px}.biq-tour-panel{grid-template-columns:1fr}.biq-tour-stage{min-height:0}.biq-tour-controls{gap:14px}.biq-tour-screens{display:flex;overflow-x:auto;padding-bottom:4px}.biq-tour-screens button{min-width:180px;flex:1}.biq-tour-caption{margin-top:0!important}.biq-support-grid{gap:20px}.biq-footer-top{grid-template-columns:1fr 1fr}.biq-footer-top>div{grid-column:1/-1}}
@media(max-width:600px){.biq-wrap{width:calc(100% - 32px)}.biq-nav{height:72px;gap:12px}.biq-logo{font-size:21px}.biq-logo img{width:32px;height:32px}.biq-nav nav{gap:8px}.biq-nav .biq-button{font-size:12px;min-height:40px;padding:8px 11px}.biq-preferences{gap:0}.biq-preferences button{width:36px;height:36px}.biq-nav-cta-label{display:inline}.biq-hero{grid-template-columns:1fr;gap:24px;padding:28px 24px;margin-top:8px;border-radius:12px}.biq-hero h1{font-size:34px;line-height:1.14;margin-bottom:14px}.biq-hero .biq-intro{font-size:17px;line-height:1.6}.biq-hero .biq-actions{margin-top:20px}.biq-hero .biq-small{margin-top:14px}.biq-hero-art>img{height:190px;object-position:center}.biq-portals{margin-top:16px}.biq-portal-card{padding:16px 12px;grid-template-columns:24px 1fr;gap:8px}.biq-portal-card h2{font-size:16px}.biq-portal-card p{font-size:13px;line-height:1.5}.biq-portal-action{font-size:13px;padding-top:4px}.biq-release-updated{font-size:9px}.biq-section{padding-block:36px}.biq-section h2{font-size:27px}.biq-section-heading{margin-bottom:22px}.biq-workflows{gap:24px 20px}.biq-workflows h3{font-size:17px}.biq-workflows p{font-size:15px}.biq-capabilities article{grid-template-columns:minmax(0,1fr) 18px;gap:8px;padding:16px 0}.biq-capabilities h3{font-size:18px}.biq-capabilities p{grid-column:1;font-size:16px}.biq-capabilities article>span{grid-column:2;grid-row:1}.biq-android-details{padding:20px}.biq-tour-tabs{padding:8px;gap:4px}.biq-tour-tabs button{font-size:13px;padding:10px 12px}.biq-tour-stage{padding:8px}.biq-tour-stage--mobile img{height:400px}.biq-tour-controls{padding:18px}.biq-tour-controls>div:first-child p{display:none}.biq-tour-screens button{font-size:13px;min-width:160px}.biq-support-grid{grid-template-columns:1fr;gap:24px}.biq-faq summary{font-size:16px}.biq-cta{padding:26px 22px;gap:22px;margin-bottom:36px}.biq-cta h2{font-size:26px}.biq-cta .biq-actions{gap:10px}.biq-cta .biq-button,.biq-cta .biq-secondary{font-size:13px;padding-inline:12px}.biq-footer{padding-top:32px}.biq-footer-top{gap:28px}.biq-footer nav{font-size:13px}.biq-footer nav a{min-height:44px}.biq-footer-bottom{gap:10px;font-size:10px}}
.biq-release-info{margin-top:12px}.biq-release-info summary{font-size:12px;cursor:pointer;color:var(--muted)}.biq-release-info dl{display:flex;flex-wrap:wrap;gap:20px;font-size:12px;margin-top:10px}.biq-release-info dt{font-weight:500}.biq-release-info dd{margin:4px 0 0}.biq-release-updated{font-size:12px}
@media(max-width:600px){.biq-tour-tabs{display:grid;grid-template-columns:1fr 1fr}.biq-tour-tabs button{white-space:normal;text-align:center}.biq-tour-screens{display:grid;overflow:visible}.biq-tour-screens button{min-width:0}.biq-portal-card p{min-height:0}}
@media(max-width:359px){.biq-portals{grid-template-columns:1fr}.biq-portal-card{border-right:0;border-bottom:1px solid var(--line,#e4e7f0)}.biq-hero{padding:24px 20px}.biq-hero h1{font-size:30px}.biq-hero .biq-actions{align-items:stretch;flex-direction:column}.biq-workflows{grid-template-columns:1fr}}

/* Product-led opening: original identity, real interface proof and distinct workflow story. */
.biq-nav { height: 84px; }
.biq-hero-canvas { background: #1e1b4b; color: #fff; overflow: hidden; }
.biq-hero { min-height: 550px; grid-template-columns: .85fr 1.15fr; padding: 52px 0 48px; margin-top: 0; border-radius: 0; background: transparent; gap: 48px; }
.biq-hero h1 { font-size: clamp(38px,4.5vw,62px); letter-spacing: -.04em; line-height: 1.08; max-width: 11ch; }
.biq-hero .biq-intro { max-width: 33ch; margin-top: 24px; }
.biq-hero .biq-small { margin-top: 24px; }
.biq-hero .biq-button { background: #fff; color: #312e81!important; }
.biq-hero .biq-button:hover { background: #e0e7ff; }
.biq-hero-art { position: relative; overflow: visible; min-height: 390px; line-height: 1.4; border-radius: 0; margin-right: 30px; padding-bottom: 35px; }
.biq-hero-browser { position: absolute; top: 12px; left: 0; right: 0; border: 1px solid #7370b0; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 24px 54px -24px rgb(0 0 0 / .55); }
.biq-browser-bar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; background: #eeedf8; color: #413d67; font-size: 11px; }
.biq-browser-bar span:last-child { margin-left: auto; }
.biq-hero-browser > img { display: block; width: 100%; height: 315px; object-fit: cover; object-position: top left; }
.biq-hero-phone { position: absolute; right: -34px; top: 116px; width: 142px; height: 294px; padding: 5px; border-radius: 23px; border: 1px solid #8785b3; background: #15132a; overflow: hidden; box-shadow: 0 14px 32px -12px rgb(0 0 0 / .6); }
.biq-hero-phone > img { width: 100%; height: 100%; border-radius: 18px; object-fit: cover; object-position: top; }
.biq-hero-art figcaption { position: absolute; left: 4px; bottom: 4px; font-size: 12px; color: #c7d2fe; max-width: calc(100% - 125px); }
.biq-portals { margin-top: 0; border-radius: 0 0 16px 16px; border-top: 0; }
.biq-portal-card { padding: 24px; }
.biq-portal-card p { min-height: 0; }
.biq-section { padding-block: 64px; }
.biq-workflow-composition { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; }
.biq-workflow-scene { position: relative; border-radius: 20px; overflow: hidden; background: #1e1b4b; margin: 0; }
.biq-workflow-scene img { width: 100%; height: 370px; object-fit: cover; }
.biq-workflow-scene figcaption { padding: 0 22px 18px; color: #e0e7ff; font-size: 13px; }
.biq-workflows { display: flex; flex-direction: column; gap: 0; }
.biq-workflows article { padding: 18px 0; border: 0; border-bottom: 1px solid var(--line,#e4e7f0); }
.biq-workflows article:first-child { padding-top: 0; }
.biq-workflows h3 { font-size: 20px; }
.biq-workflows p { margin-top: 8px; font-size: 16px; }
.biq-mobile { padding: 36px; background: var(--surface,#fff); border: 1px solid var(--line,#e4e7f0); border-radius: 20px; margin-block: 32px; }
.biq-android-details { padding: 0; background: transparent; border: 0; }
.biq-nav nav > a, .biq-footer nav a { text-underline-offset: 5px; }
.biq-nav nav > a:not(.biq-button):hover, .biq-footer nav a:hover { text-decoration: underline; }
@media(max-width:1100px) { .biq-hero { gap: 30px; min-height: 520px; } .biq-hero-art { margin-right: 20px; } .biq-hero-browser > img { height: 290px; } .biq-hero-phone { width: 125px; height: 264px; top: 125px; } .biq-workflow-composition { gap: 28px; } }
@media(max-width:800px) { .biq-hero { grid-template-columns: 1fr; padding: 36px 0; gap: 30px; } .biq-hero h1 { max-width: 16ch; font-size: 46px; } .biq-hero-copy { max-width: 560px; } .biq-hero-art { min-height: 410px; margin-right: 38px; } .biq-hero-browser > img { height: 320px; } .biq-hero-phone { width: 142px; height: 294px; top: 110px; } .biq-workflow-composition { grid-template-columns: 1fr; gap: 28px; } .biq-workflow-scene img { height: 300px; } .biq-section { padding-block: 40px; } .biq-mobile { padding: 24px; } }
@media(max-width:600px) { .biq-nav { height: 72px; } .biq-nav .biq-nav-cta-label { font-size: 11px; } .biq-hero { padding: 32px 0 24px; gap: 24px; } .biq-hero h1 { font-size: 40px; max-width: 12ch; } .biq-hero .biq-intro { font-size: 17px; margin-top: 16px; } .biq-hero-art { margin-right: 22px; min-height: 284px; } .biq-hero-browser > img { height: 205px; } .biq-browser-bar { padding: 8px; font-size: 9px; } .biq-hero-phone { width: 98px; height: 202px; right: -20px; top: 76px; padding: 4px; border-radius: 17px; } .biq-hero-phone > img { border-radius: 13px; } .biq-hero-art figcaption { font-size: 10px; max-width: calc(100% - 80px); bottom: 6px; } .biq-portal-card { padding: 18px 14px; } .biq-portal-card p { font-size: 14px; } .biq-portals { border-radius: 0 0 12px 12px; } .biq-mobile { width: calc(100% - 32px); padding: 22px; } .biq-workflows h3 { font-size: 19px; } .biq-workflows p { font-size: 16px; } }
@media(prefers-reduced-motion:reduce){.biq-landing *{transition:none!important;animation:none!important;scroll-behavior:auto!important}.biq-hero-art{clip-path:none!important}}

`;
