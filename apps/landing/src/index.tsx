import { BRAND, BROKERIQ_COMPANY } from '@brokeriq/shared';
import { LandingMotion } from './landing-motion';
import { ProductTour, type ProductGallery } from './product-tour';
import { styles } from './landing-styles';

const workflows = [
  ['01', 'Know what’s available', 'Keep Available, Survey and All Inventory organised with folders and precise filters.'],
  ['02', 'Keep follow-ups in context', 'See client requirements, conversations and visits alongside the contact record.'],
  ['03', 'Capture first. Review before saving.', 'Scan a document or import a PDF, then check the extracted records before accepting them.'],
  ['04', 'Give your team a shared view', 'Keep assignments, activity and connection status clear across Web and Android.'],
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
  [
    'Which portal should I use?',
    'Use the Broker Portal for firm operations, the Owner Portal for your properties and submissions, and the User Portal to explore published rentals.',
  ],
  [
    'Can agents see every inventory detail?',
    'Broker Admins choose Agent permissions and can grant property or sector access for a set duration, with optional detail updates. Export needs an explicit grant.',
  ],
  [
    'How do I bring in inventory?',
    'Use Add property, Survey, document capture or PDF Inventory. Review extracted records through the existing approval workflow.',
  ],
  [
    'Where do I check messaging setup?',
    'Your firm’s Settings and Connections show integration configuration and connection status. Access depends on your role.',
  ],
  [
    'Do Web and Android use separate inventories?',
    'Both connect to the same workspace and account permissions. Mobile provides native lists, forms and field-work controls.',
  ],
];
const portalCards = [
  {
    key: 'user',
    title: 'User Portal',
    description: 'Explore published rentals and send an enquiry to the broker.',
    action: 'Open User Portal',
    href: '/user',
    icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  },
  {
    key: 'broker',
    title: 'Broker Portal',
    description: 'Bring inventory, client follow-ups and your team into one organised workspace.',
    action: 'Open Broker Portal',
    href: '/login?next=/broker',
    icon: 'M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12a23 23 0 0 0 18 0M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
  },
  {
    key: 'owner',
    title: 'Owner Portal',
    description: 'Manage your properties and keep availability up to date.',
    action: 'Open Owner Portal',
    href: '/owner',
    icon: 'm2 11 10-8 10 8M5 9v11h5v-6h4v6h5V9',
  },
  {
    key: 'android',
    title: 'Android App',
    description: 'Take your inventory and follow-ups with you.',
    action: 'Download App',
    href: '#android',
    icon: 'M6 11h12V8a6 6 0 0 0-12 0v3Zm0 0v8h12v-8M8 19v3m8-3v3M3 11v6m18-6v6M7 2l1 2m9-2-1 2M9 7h.01M15 7h.01',
  },
] as const;

function ReleaseTimestamp({ updatedAt }: { updatedAt?: string }) {
  if (!updatedAt || !Number.isFinite(new Date(updatedAt).getTime())) return null;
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
  releaseUpdates,
  preferences,
  galleries = [],
}: {
  preferences?: React.ReactNode;
  apkUrl?: string;
  contact?: { email?: string; phone?: string; address?: string };
  checksum?: string;
  galleries?: ProductGallery[];
  releaseUpdates?: { user: string; broker: string; android: string; androidBuiltAt?: string; androidVersion?: string; androidBuild?: number };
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
          <a href="#platform">How it works</a>
          <a href="#portals">Choose a portal</a>
          <a href="#screenshots">Screenshots</a>
          <a href="/guides">Guides</a>
          <a href="/user">Find a rental</a>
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
          <summary aria-label="Open navigation menu">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </summary>
          <nav aria-label="Mobile navigation">
            <a href="#platform">How it works</a>
            <a href="#portals">Choose a portal</a>
            <a href="#screenshots">Screenshots</a>
            <a href="/guides">Guides</a>
            <a href="/user">Find a rental</a>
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
              <p className="biq-intro">Keep your inventory, client conversations and team’s next steps connected—on Web and Android.</p>
              <div className="biq-actions">
                <a className="biq-button" href="/login?next=/broker">
                  Open workspace <span aria-hidden="true">↗</span>
                </a>
                <a className="biq-secondary" href="/user">
                  Explore rentals
                </a>
              </div>
              <p className="biq-small">Built for Gurugram real estate · हिंदी & English</p>
            </div>
            <figure className="biq-hero-art" data-biq-reveal data-biq-delay="1">
              <div className="biq-hero-browser">
                <div className="biq-browser-bar">
                  <img src="/brand/mark-transparent-v2.png" width="18" height="18" alt="" />
                  <span>BrokerIQ workspace</span>
                  <span>Web</span>
                </div>
                <img
                  src="/product/ui125-web-broker-inventory.webp"
                  alt="BrokerIQ property entry in the Web workspace; private details concealed"
                  width="1440"
                  height="1000"
                  fetchPriority="high"
                />
              </div>
              <div className="biq-hero-phone">
                <img src="/product/ui125-native-000-add-property.webp" alt="BrokerIQ native Android property form" width="720" height="1600" />
              </div>
              <figcaption>The same workspace, wherever the day takes you.</figcaption>
            </figure>
            <div className="biq-hero-proof" data-biq-reveal="surface">
              <p>One clear workspace for inventory, people and next steps.</p>
              <div className="biq-hero-proof-line">
                <span>Web workspace</span>
                <span>Android app</span>
                <span>Gurugram teams</span>
              </div>
            </div>
          </section>
        </div>
        <section id="portals" className="biq-portal-section biq-wrap" aria-labelledby="portals-title" tabIndex={-1}>
          <div className="biq-portal-heading" data-biq-reveal="heading">
            <h2 id="portals-title">Start where you need to.</h2>
            <p>Find a rental, run your firm or manage your properties.</p>
          </div>
          <div className="biq-portals">
            {[portalCards[1], portalCards[0], portalCards[2], portalCards[3]].map(({ key, title, description, action, href, icon }, index) => (
              <a
                key={key}
                className={`biq-portal-entry biq-portal-entry--${key}`}
                href={key === 'android' ? apkUrl || href : href}
                target={key === 'broker' ? '_blank' : undefined}
                rel={key === 'broker' ? 'noopener noreferrer' : undefined}
                data-biq-reveal={key === 'broker' ? 'surface' : 'row'}
                data-biq-delay={Math.min(index, 2)}
              >
                <span className="biq-portal-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d={icon} />
                  </svg>
                </span>
                <div className="biq-portal-copy">
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
                <span className="biq-portal-action">
                  {action}
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </span>
              </a>
            ))}
          </div>
          {releaseUpdates && (
            <dl className="biq-build-updates" aria-label="Latest build updates" data-no-i18n>
              <div>
                <dt>Web updated</dt>
                <dd>
                  <ReleaseTimestamp updatedAt={releaseUpdates.broker} />
                </dd>
              </div>
              <div>
                <dt>
                  Android{releaseUpdates.androidVersion ? ` v${releaseUpdates.androidVersion}` : ''}
                  {releaseUpdates.androidBuild ? ` · Build ${releaseUpdates.androidBuild}` : ''}
                </dt>
                <dd>
                  Built <ReleaseTimestamp updatedAt={releaseUpdates.androidBuiltAt || releaseUpdates.android} />
                </dd>
              </div>
            </dl>
          )}
          {releaseUpdates && (
            <a className="biq-small" href="/updates">
              View module release history →
            </a>
          )}
        </section>
        <section id="platform" className="biq-section biq-wrap" tabIndex={-1}>
          <div className="biq-section-heading" data-biq-reveal="heading">
            <div>
              <h2>Keep the day moving.</h2>
            </div>
            <p>Find the right record. Pick up where you left off.</p>
          </div>
          <div className="biq-workflow-composition">
            <figure className="biq-workflow-scene" data-biq-reveal="surface" data-biq-scroll="architecture">
              <img
                src="/product/brokeriq-property-workspace-v2.webp"
                alt="Conceptual architectural illustration, not a property listing"
                width="1440"
                height="960"
                loading="lazy"
              />
              <figcaption>Made for Gurugram property teams.</figcaption>
            </figure>
            <div className="biq-workflows">
              {workflows.map(([n, title, text], index) => (
                <article key={n} data-biq-reveal data-biq-delay={index}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        {galleries.length > 0 && (
          <section id="screenshots" className="biq-section biq-wrap" aria-labelledby="screenshots-title">
            <div className="biq-section-heading">
              <h2 id="screenshots-title">See BrokerIQ at work.</h2>
              <p>Explore the interface. Private details are concealed.</p>
            </div>
            <ProductTour galleries={galleries} />
          </section>
        )}
        <section className="biq-section biq-wrap" aria-labelledby="capabilities-title">
          <div className="biq-section-heading" data-biq-reveal="heading">
            <div>
              <h2 id="capabilities-title">The tools your day depends on.</h2>
            </div>
            <p>Inventory, clients and field work, connected.</p>
          </div>
          <div className="biq-capabilities">
            {capabilities.map(([title, text], index) => (
              <article key={title} data-biq-reveal="row" data-biq-delay={index % 2}>
                <h3>{title}</h3>
                <p>{text}</p>
                <span aria-hidden="true">↗</span>
              </article>
            ))}
          </div>
          <p className="biq-setup-note">Available features depend on your firm’s modules, permissions and configured connections.</p>
        </section>
        <section id="android" className="biq-section biq-wrap biq-mobile" tabIndex={-1}>
          <div data-biq-reveal>
            <h2>Your workspace goes with you.</h2>
            <p>Look up inventory, capture documents and follow up while you’re out. Saved broker drafts stay on your device when you’re offline.</p>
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
          <div className="biq-android-details" data-biq-reveal="surface">
            <h3>Install or update</h3>
            <p>Download the signed Android app, then open it and sign in with your existing account. Keep the installed app in place when upgrading.</p>
            <p>
              <a href="/guides">Read the broker setup guide</a>
            </p>
            {releaseUpdates && (
              <details className="biq-release-info">
                <summary>Release information</summary>
                <dl>
                  <div>
                    <dt>Web portals</dt>
                    <dd>
                      <ReleaseTimestamp updatedAt={releaseUpdates.broker} />
                    </dd>
                  </div>
                  <div>
                    <dt>Android app</dt>
                    <dd>
                      <ReleaseTimestamp updatedAt={releaseUpdates.android} />
                    </dd>
                  </div>
                </dl>
              </details>
            )}
            {checksum && (
              <details>
                <summary>Verify the APK checksum</summary>
                <code>{checksum}</code>
              </details>
            )}
          </div>
        </section>
        <section id="support" className="biq-section biq-wrap" aria-labelledby="support-title">
          <div className="biq-section-heading" data-biq-reveal="heading">
            <div>
              <h2 id="support-title">A little help, right when you need it.</h2>
            </div>
            <p>Clear guides in Hindi and English, plus support for your account and firm.</p>
          </div>
          <div className="biq-support-grid">
            <article data-biq-reveal="row">
              <h3>Get started with confidence</h3>
              <p>Follow practical guides for sign-in, inventory, leads, Inbox and administration.</p>
              <a href="/guides">Open user guides</a>
            </article>
            <article data-biq-reveal="row" data-biq-delay="1">
              <h3>Talk to our team</h3>
              <p>Get help with your account, a listing or your firm’s setup.</p>
              <a href="/help">Help centre</a> <a href="/contact">Contact</a>
            </article>
            <article data-biq-reveal="row" data-biq-delay="2">
              <h3>Stay in control of your data</h3>
              <p>Read the policies and learn how to request account deletion.</p>
              <a href="/p/terms">Terms</a> · <a href="/p/privacy">Privacy</a> · <a href="/account-deletion">Account deletion</a>
            </article>
          </div>
        </section>
        <section id="faq" className="biq-section biq-wrap biq-faq-section" aria-labelledby="faq-title" tabIndex={-1}>
          <div className="biq-section-heading" data-biq-reveal="heading">
            <h2 id="faq-title">Answers before you get started.</h2>
          </div>
          <div className="biq-faq" data-biq-reveal="surface">
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="biq-wrap">
          <div className="biq-cta" data-biq-reveal>
            <h2>Bring your property work together.</h2>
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
      <footer className="biq-footer" data-biq-scroll="footer">
        <img
          className="biq-footer-scene"
          src="/product/brokeriq-footer-skyline-v1.webp"
          width="1920"
          height="640"
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
        />
        <div className="biq-wrap">
          <div className="biq-footer-top" data-biq-reveal="row">
            <div className="biq-footer-brand">
              <a className="biq-logo" data-no-i18n href="/">
                <img src="/brand/mark-transparent-v2.png" alt="" width="38" height="38" />
                Broker<span>IQ</span>
              </a>
              <p>Your property work, connected.</p>
              <p className="biq-footer-description">
                Inventory. Clients. Conversations.
                <br />
                On Web and Android.
              </p>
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
              <a href="/guides">Guides</a>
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
              <a href={BROKERIQ_COMPANY.website} target="_blank" rel="noopener noreferrer" className="company-credit-link">
                {BROKERIQ_COMPANY.name}
              </a>{' '}
              · CIN {BROKERIQ_COMPANY.cin}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
