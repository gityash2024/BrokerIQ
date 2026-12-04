import { BRAND, BROKERIQ_COMPANY } from '@brokeriq/shared';
import { LandingMotion } from './landing-motion';
import { ProductTour } from './product-tour';
import { styles } from './landing-styles';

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
          <img src="/brand/mark-transparent-v2.png" alt="" width="38" height="38" />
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
        <details className="biq-mobile-menu">
          <summary aria-label="Open navigation menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg></summary>
          <nav aria-label="Mobile navigation">
            <a href="#platform">Platform</a>
            <a href="#screenshots">Screenshots</a>
            <a href="/guides">User guides</a>
            <a href="/user">Find a property</a>
            <a href="#android">Android app</a>
            <a href="#support">Help & support</a>
          </nav>
        </details>
      </header>
      <main>
        <div className="biq-hero-canvas">
          <img className="biq-hero-scene" src="/product/brokeriq-property-workspace-v2.webp" alt="" aria-hidden="true" width="1440" height="960" />
          <section className="biq-hero biq-wrap">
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
              <a className="biq-button" href="/login?next=/broker">Open workspace <span aria-hidden="true">↗</span></a>
              <a className="biq-secondary" href="/user">Explore rentals</a>
            </div>
            <p className="biq-small">For Gurugram real estate · हिंदी & English</p>
          </div>
          <figure className="biq-hero-art" data-biq-reveal data-biq-delay="1">
            <div className="biq-hero-browser">
              <div className="biq-browser-bar"><img src="/brand/mark-transparent-v2.png" width="18" height="18" alt="" /><span>BrokerIQ workspace</span><span>Web</span></div>
              <img src="/product/ui125-web-broker-inventory.webp" alt="BrokerIQ property entry in the Web workspace; private details concealed" width="1440" height="1000" fetchPriority="high" />
            </div>
            <div className="biq-hero-phone"><img src="/product/ui125-native-000-add-property.webp" alt="BrokerIQ native Android property form" width="720" height="1600" /></div>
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
                {action}<span aria-hidden="true">↗</span>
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
        <img className="biq-footer-scene" src="/product/brokeriq-footer-skyline-v1.webp" width="1920" height="640" alt="" aria-hidden="true" loading="lazy" decoding="async" />
        <div className="biq-wrap">
          <div className="biq-footer-top">
            <div className="biq-footer-brand">
              <a className="biq-logo" data-no-i18n href="/">
                <img src="/brand/mark-transparent-v2.png" alt="" width="38" height="38" />
                Broker<span>IQ</span>
              </a>
              <p>
                Your property workspace.
              </p>
              <p className="biq-footer-description">Inventory, clients and conversations.<br />Connected on Web and Android.</p>
              <div className="biq-footer-contact">
                {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
                {contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}
                {contact?.address && <p>{contact.address}</p>}
              </div>
            </div>
            <nav aria-label="Footer portals">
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
            <nav aria-label="Footer support">
              <strong>Resources</strong>
              <a href="/guides">User guides</a>
              <a href="/help">Help & support</a>
              <a href="/contact">Contact</a>
            </nav>
            <nav aria-label="Footer legal">
              <strong>Legal & privacy</strong>
              <a href="/p/privacy">Privacy policy</a>
              <a href="/p/terms">Terms of use</a>
              <a href="/account-deletion">Account deletion</a>
            </nav>
          </div>
          <div className="biq-footer-bottom">
            <span>© {new Date().getFullYear()} BrokerIQ</span>
            <span>
              <a href={BROKERIQ_COMPANY.website} target="_blank" rel="noopener noreferrer" className="company-credit-link">{BROKERIQ_COMPANY.name}</a> · CIN {BROKERIQ_COMPANY.cin}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
