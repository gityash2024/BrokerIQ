import Link from 'next/link';
import { Building2, MessageSquareText, UsersRound } from 'lucide-react';
import { Logo } from '../ui/misc';

export function AuthShell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle?: React.ReactNode }) {
  return (
    <div className="auth-layout min-h-dvh">
      <header className="auth-topbar">
        <Link href="/" aria-label="BrokerIQ home">
          <Logo />
        </Link>
        <Link href="/help">Help & support</Link>
      </header>
      <main className="auth-composition">
        <section className="auth-story text-white" aria-labelledby="auth-story-title">
          <div className="auth-story-copy">
            <h2 id="auth-story-title">
              Your property work.
              <br />
              <span>All connected.</span>
            </h2>
            <p>Inventory, clients and conversations, together in your BrokerIQ workspace.</p>
          </div>
          <div className="auth-scene" aria-hidden="true">
            <img src="/product/brokeriq-property-workspace-v2.webp" alt="" width="1440" height="960" />
          </div>
          <div className="auth-workflows">
            {[
              [Building2, 'Inventory & availability'],
              [MessageSquareText, 'Clients & conversations'],
              [UsersRound, 'Team & permissions'],
            ].map(([Icon, label]: any) => (
              <div key={label}>
                <Icon aria-hidden="true" className="size-4" />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="auth-entry">
          <div className="auth-form w-full max-w-md">
            <h1 className="font-display text-3xl font-medium tracking-tight">{title}</h1>
            {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
            <div className="mt-7">{children}</div>
          </div>
          <p className="auth-policy">
            By continuing, you agree to our <Link href="/p/terms">Terms</Link> and <Link href="/p/privacy">Privacy policy</Link>.
          </p>
        </section>
      </main>
      <footer className="auth-footer">
        © {new Date().getFullYear()} BrokerIQ <Link href="/">Back to website</Link>
      </footer>
    </div>
  );
}
