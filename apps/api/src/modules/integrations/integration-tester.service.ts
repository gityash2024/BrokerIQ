import { inspectTextbeeDevice } from '../../core/sms/textbee.client';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import { getIntegration } from '@brokeriq/shared';
import { SettingsService } from '../../core/settings/settings.service';
import { MailService } from '../../core/mail/mail.service';
import { AiService } from '../../core/ai/ai.service';
import { MediaService } from '../../core/media/media.service';
import { PrismaService } from '../../prisma/prisma.service';
import { fetchHousingLeads } from '../connectors/portals/housing.client';
import { exotelAuth, exotelBase } from '../calls/calls.service';
import { EmSignerClient } from '../rentals/emsigner.client';

export const GRAPH = 'https://graph.facebook.com/v21.0';

/** Runs a real, harmless API call against a provider to verify saved credentials. */
@Injectable()
export class IntegrationTesterService {
  constructor(
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly ai: AiService,
    private readonly media: MediaService,
    private readonly prisma: PrismaService,
  ) {}

  async test(key: string, orgId: string | null, actorEmail: string): Promise<{ ok: boolean; message: string }> {
    const def = getIntegration(key);
    if (!def) throw new BadRequestException('Unknown integration');
    const values =
      key === 'openrouter' && !orgId
        ? await this.settings.openRouterTestCredentials()
        : key === 'textbee'
          ? orgId
            ? await this.settings.resolveOrganizationOnly(key, orgId)
            : null
          : await this.settings.resolve(key, orgId);
    if (!values) {
      const r = { ok: false, message: 'पहले सारे required fields भरकर Save करें।' };
      await this.settings.recordTest(key, orgId, false, r.message).catch(() => undefined);
      return r;
    }
    let result: { ok: boolean; message: string };
    try {
      result = { ok: true, message: await this.run(key, values, actorEmail) };
    } catch (e) {
      result = { ok: false, message: (e as Error).message || 'Test failed' };
    }
    await this.settings.recordTest(key, orgId, result.ok, result.message);
    await this.prisma.integrationLog.create({
      data: { organizationId: orgId, integration: key, action: 'test', success: result.ok, message: result.message.slice(0, 500) },
    });
    return result;
  }

  private async run(key: string, v: Record<string, any>, actorEmail: string): Promise<string> {
    switch (key) {
      case 'emsigner': {
        const emsigner = new EmSignerClient(v);
        await emsigner.connect();
        return `emSigner ${emsigner.mode} login verified. No agreement was submitted.`;
      }
      case 'textbee': {
        const { device, selected } = await inspectTextbeeDevice(v);
        return `Textbee device enabled: ${String(device.name || device.model || 'Android').slice(0, 60)}; SIM ${selected.subscriptionId}. Last heartbeat: ${typeof device.lastHeartbeat === 'string' ? device.lastHeartbeat : 'unknown'}. No SMS sent.`;
      }
      case 'smtp':
        await this.mail.test(v, actorEmail);
        return `SMTP connected — test email ${actorEmail} पर भेजा गया`;
      case 'zoho_mail':
        await this.mail.testZoho(v, actorEmail);
        return `Zoho Mail accepted — test email ${actorEmail} पर भेजा गया; mailbox में receipt verify करें`;
      case 'qwen_local':
      case 'openrouter':
      case 'groq':
      case 'gemini':
        return `AI response — ${await this.ai.test(key, v)}`;
      case 'organic_web_search': {
        const response = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          headers: { Authorization: 'Bearer ' + v.apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'Gurugram district Haryana official website', search_depth: 'basic', max_results: 1, auto_parameters: false }),
        });
        if (!response.ok) throw new Error('Tavily returned HTTP ' + response.status + '. Check the key and Researcher quota.');
        const body = await response.json();
        if (!Array.isArray(body.results)) throw new Error('Tavily returned an invalid search response.');
        return `Tavily accepted the authenticated search · ${body.results.length} source link(s)`;
      }
      case 'cloudinary':
        return `Cloudinary: ${await this.media.testCloudinary(v)}`;
      case 's3':
        await this.media.testS3(v);
        return 'Bucket reachable';
      case 'razorpay': {
        const res = await fetch('https://api.razorpay.com/v1/orders?count=1', {
          headers: { Authorization: 'Basic ' + Buffer.from(`${v.keyId}:${v.keySecret}`).toString('base64') },
        });
        if (!res.ok) throw new Error(`Razorpay ${res.status}: ${((await res.json().catch(() => ({}))) as any)?.error?.description ?? 'invalid keys'}`);
        return `Razorpay keys valid (${String(v.keyId).startsWith('rzp_live') ? 'LIVE' : 'TEST'} mode)`;
      }
      case 'stripe_test': {
        if (!/^sk_test_[A-Za-z0-9_]{8,}$/.test(String(v.secretKey ?? '')) || !/^whsec_[A-Za-z0-9_]{8,}$/.test(String(v.webhookSecret ?? '')))
          throw new BadRequestException('Valid Stripe test secret and webhook signing secret are required. Live charging is disabled.');
        const response = await fetch('https://api.stripe.com/v1/balance', {
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(10_000),
          headers: { Authorization: `Bearer ${v.secretKey}`, 'Stripe-Version': '2026-11-18.endive' },
        });
        if (!response.ok) throw new Error(`Stripe test connection returned HTTP ${response.status}. Check test credentials.`);
        const balance = await response.json();
        if (balance?.object !== 'balance' || balance?.livemode !== false) throw new Error('Expected Stripe test balance. Live charging is disabled.');
        return 'Stripe test balance reachable. No payment created or charged; webhook delivery still requires a signed test event.';
      }
      case 'whatsapp':
      case 'whatsapp_platform': {
        const res = await fetch(`${GRAPH}/${v.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`, {
          headers: { Authorization: `Bearer ${v.accessToken}` },
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message ?? `Meta ${res.status}`);
        return `Connected: ${data.verified_name ?? ''} ${data.display_phone_number ?? ''} (quality: ${data.quality_rating ?? 'n/a'})`;
      }
      case 'meta_pages': {
        const page = await fetch(`${GRAPH}/${v.pageId}?fields=name&access_token=${encodeURIComponent(v.accessToken)}`);
        const p: any = await page.json().catch(() => ({}));
        if (!page.ok) throw new Error(p?.error?.message ?? `Meta ${page.status}`);
        let ig = '';
        if (v.igUserId) {
          const res = await fetch(`${GRAPH}/${v.igUserId}?fields=username&access_token=${encodeURIComponent(v.accessToken)}`);
          const d: any = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(`Instagram: ${d?.error?.message ?? `Meta ${res.status}`}`);
          ig = ` · Instagram @${d.username}`;
        }
        return `Connected: Facebook Page "${p.name}"${ig}`;
      }
      case 'meta_leads': {
        const res = await fetch(`${GRAPH}/${v.pageId}?fields=name&access_token=${encodeURIComponent(v.pageAccessToken)}`);
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message ?? `Meta ${res.status}`);
        return `Page connected: ${data.name}`;
      }
      case 'email_inbox': {
        const client = new ImapFlow({ host: v.host, port: Number(v.port), secure: v.secure !== false, auth: { user: v.user, pass: v.pass }, logger: false });
        await client.connect();
        const box = await client.mailboxOpen('INBOX');
        await client.logout();
        return `Inbox connected — ${box.exists} emails`;
      }
      case 'housing_api': {
        const now = Math.floor(Date.now() / 1000);
        // Housing Lead API enforces date difference <= 2 days (error phl-5 if > 2 days)
        const maxSpanSec = 2 * 86400 - 120;
        const rows = await fetchHousingLeads(
          { profileId: v.profileId, encryptionKey: v.encryptionKey, accountType: v.accountType, listingIds: v.listingIds },
          now - maxSpanSec,
          now,
        );
        return `Housing connected — पिछले 48 घंटे में ${rows.length} leads`;
      }
      case 'exotel': {
        const res = await fetch(`${exotelBase(v as any)}.json`, { headers: { Authorization: exotelAuth(v as any) } });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`Exotel ${res.status}: ${data?.RestException?.Message ?? 'API key / token / SID गलत है'}`);
        return `Exotel connected: ${data?.Account?.FriendlyName ?? v.accountSid} (${data?.Account?.Status ?? 'active'})`;
      }
      case 'maptiler': {
        const res = await fetch(`https://api.maptiler.com/maps/${v.style ?? 'streets-v2'}/style.json?key=${v.apiKey}`);
        if (!res.ok) throw new Error(`MapTiler ${res.status}`);
        return 'MapTiler key valid';
      }
      default:
        return 'Saved (इस integration का automatic test उपलब्ध नहीं है)';
    }
  }
}
