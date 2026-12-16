/**
 * Integration registry — single source of truth for every third-party credential.
 * The Super Admin "Credentials Center" and the broker "Connectors" pages render
 * their forms and how-to guides directly from this file, and the API validates
 * saved values against it.
 */

export type IntegrationScope = 'platform' | 'organization';
export type IntegrationCategory = 'auth' | 'email' | 'storage' | 'ai' | 'payments' | 'messaging' | 'leads' | 'maps' | 'push' | 'monitoring';
export type IntegrationFieldType = 'text' | 'password' | 'number' | 'boolean' | 'select' | 'textarea' | 'url' | 'email';

export interface IntegrationField {
  key: string;
  label: string;
  type: IntegrationFieldType;
  required?: boolean;
  /** OAuth bootstrap can be saved before this server-generated required credential exists. */
  setupOptional?: boolean;
  /** Encrypted at rest and never returned to the client in plain text */
  secret?: boolean;
  /** Safe to expose to web/mobile clients via /public/config */
  public?: boolean;
  placeholder?: string;
  help?: string;
  options?: { label: string; value: string }[];
  default?: string | number | boolean;
}

export interface IntegrationDef {
  key: string;
  name: string;
  category: IntegrationCategory;
  scope: IntegrationScope;
  description: string;
  /** What the free tier gives you */
  freeTier: string;
  docsUrl: string;
  /** Step-by-step (Hindi) guide to obtain the credentials */
  steps: string[];
  fields: IntegrationField[];
  /** Features that stop working without this integration */
  usedFor: string[];
  testable: boolean;
  /** Integrations that can replace each other share a group (e.g. storage) */
  group?: string;
}

const API = '{API_URL}';

export const INTEGRATIONS: IntegrationDef[] = [
  {
    key: 'emsigner',
    name: 'eMudhra emSigner',
    category: 'auth',
    scope: 'platform',
    description: 'Landlord and tenant digital signatures through eMudhra emSigner.',
    freeTier: 'Developer sandbox requires provisioning by emSigner.',
    docsUrl: 'https://developers.emsigner.com/esignature-api/getting-started/going-live.html',
    steps: [
      'emSigner Developer Contact पर API-enabled sandbox माँगें।',
      'emSigner Settings → Apps में app बनाएँ और Settings → Manage Auth Token से उसी app का token बनाएँ।',
      'Sandbox चुनें और credentials यहाँ save करें। Test connection provider login की जाँच करता है।',
      'Production mode के लिए provider की live subscription और अलग credentials जोड़ें।',
    ],
    fields: [
      {
        key: 'mode',
        label: 'Provider mode',
        type: 'select',
        required: true,
        default: 'sandbox',
        options: [
          { label: 'Sandbox', value: 'sandbox' },
          { label: 'Live', value: 'live' },
        ],
      },
      { key: 'userName', label: 'emSigner account email', type: 'email', required: true },
      { key: 'sandboxActorEmail', label: 'BrokerIQ sandbox tester email', type: 'email', help: 'Defaults to the emSigner account email.' },
      { key: 'appName', label: 'App name', type: 'text', required: true },
      { key: 'appSecret', label: 'App secret', type: 'password', required: true, secret: true },
      { key: 'userToken', label: 'User auth token', type: 'password', required: true, secret: true },
    ],
    usedFor: ['Provider digital signatures for rent agreements'],
    testable: true,
  },
  // ---------------------------------------------------------------- Email
  {
    key: 'smtp',
    name: 'Email (SMTP)',
    category: 'email',
    scope: 'platform',
    description: 'Login OTP, notifications, lead alerts और receipts भेजने के लिए email server.',
    freeTier: 'Brevo: 300 emails/day free · Gmail: ~500/day free',
    docsUrl: 'https://help.brevo.com/hc/en-us/articles/7924908994450',
    steps: [
      'https://www.brevo.com पर free account बनाइए (credit card नहीं चाहिए)।',
      'ऊपर दाईं ओर नाम पर क्लिक करें → "SMTP & API" → "SMTP" tab खोलें।',
      '"Generate a new SMTP key" दबाएँ, नाम "BrokerIQ" दें और key copy कर लें (यही Password है)।',
      'इसी page पर दिख रहा "SMTP Server" (smtp-relay.brevo.com), "Port" (587) और "Login" नीचे भरें।',
      '"Senders, Domains & Dedicated IPs" → "Senders" में अपना From email जोड़कर verify करें।',
      'विकल्प (Gmail): Google Account → Security → 2-Step Verification ON → "App passwords" → नया password बनाएँ; Host smtp.gmail.com, Port 465, Secure = ON।',
      'Save करके "Test connection" दबाएँ — आपकी email पर test mail आना चाहिए।',
    ],
    fields: [
      { key: 'host', label: 'SMTP host', type: 'text', required: true, placeholder: 'smtp-relay.brevo.com' },
      { key: 'port', label: 'Port', type: 'number', required: true, default: 587 },
      { key: 'secure', label: 'Secure (SSL, port 465)', type: 'boolean', default: false },
      { key: 'user', label: 'Username / Login', type: 'text', required: true },
      { key: 'pass', label: 'Password / SMTP key', type: 'password', required: true, secret: true },
      { key: 'fromEmail', label: 'From email', type: 'email', required: true, placeholder: 'no-reply@yourdomain.com' },
      { key: 'fromName', label: 'From name', type: 'text', default: 'BrokerIQ' },
    ],
    usedFor: ['Email OTP login', 'Lead alerts', 'Team invites', 'Receipts'],
    testable: true,
  },
  {
    key: 'zoho_mail',
    name: 'Zoho Mail (HTTPS)',
    category: 'email',
    scope: 'platform',
    group: 'email-delivery',
    description: 'Existing Zoho mailbox से HTTPS पर OTP, recovery और invitation emails भेजें। SMTP port की जरूरत नहीं।',
    freeTier: 'Existing Zoho Mail plan और उसकी sending limits लागू हैं; कोई paid fallback नहीं।',
    docsUrl: 'https://www.zoho.com/mail/help/api/using-oauth-2.html',
    steps: [
      'अपने Zoho data center का API Console खोलें (India: https://api-console.zoho.in/)।',
      'BrokerIQ के लिए dedicated Self Client बनाएँ। Client ID और Client Secret नीचे save करें।',
      'Scopes केवल ZohoMail.messages.CREATE,ZohoMail.accounts.READ रखें; message-read/delete या organization-admin scopes न दें।',
      'Generate Code से एक short-lived authorization code बनाएँ और BrokerIQ की authorization form में भरें; code या secret chat में न भेजें।',
      'From email उसी authenticated mailbox का confirmed address/alias होना चाहिए। India region में hello@yarvixhq.com चुनें।',
      'Test connection से अपना test email भेजें। सफल test के बाद Email delivery selector में Zoho Mail चुनें।',
    ],
    fields: [
      {
        key: 'region',
        label: 'Zoho data center',
        type: 'select',
        default: 'IN',
        options: [
          { label: 'India', value: 'IN' },
          { label: 'United States', value: 'US' },
          { label: 'Europe', value: 'EU' },
          { label: 'Australia', value: 'AU' },
          { label: 'Japan', value: 'JP' },
          { label: 'Canada', value: 'CA' },
        ],
      },
      { key: 'clientId', label: 'Client ID', type: 'text', required: true },
      { key: 'clientSecret', label: 'Client Secret', type: 'password', secret: true, required: true },
      {
        key: 'refreshToken',
        label: 'Refresh token',
        type: 'password',
        secret: true,
        required: true,
        setupOptional: true,
        help: 'One-time authorization से encrypted रूप में save होगा।',
      },
      { key: 'accountId', label: 'Mail account ID (optional)', type: 'text', help: 'खाली छोड़ने पर verified sender alias से account चुनेंगे।' },
      { key: 'fromEmail', label: 'From email / verified alias', type: 'email', required: true, placeholder: 'hello@yarvixhq.com' },
    ],
    usedFor: ['Email OTP login', 'Password recovery', 'Team invitations', 'Notifications'],
    testable: true,
  },
  {
    key: 'textbee',
    name: 'SMS · Textbee Android SIM',
    category: 'messaging',
    scope: 'organization',
    description: 'Firm के online Android business SIM से SMS और delivery trail. कोई paid fallback नहीं।',
    freeTier: 'Free: कुल sent + received 300/month और 50/day. SIM/carrier SMS allowance या charges अलग लागू हैं।',
    docsUrl: 'https://textbee.dev/docs/getting-started',
    steps: [
      'https://app.textbee.dev/dashboard पर free account में Android device register करें। Pro upgrade आवश्यक नहीं है।',
      'Android app में business SIM चुनें; SIM Cards से current subscription ID लें। SIM बदलने पर ID फिर जाँचें।',
      'Device ID और API key नीचे save करें। Key encrypted रहेगी; chat में न भेजें।',
      'Receive SMS अभी OFF रखें। पहले Settings → Configure Filters → Enable SMS Filtering → Allow List में केवल business client senders के Exact rules जोड़ें। खाली allow list सभी SMS forward करती है।',
      'Personal/banking/OTP messages forward न करें। Filters जाँचने के बाद ही inbound enable करें।',
      'Test connection केवल device/SIM जाँचता है; SMS नहीं भेजता। Delivery के लिए public HTTPS signed webhook जोड़ना होगा।',
    ],
    fields: [
      { key: 'apiKey', label: 'Textbee API key', type: 'password', secret: true, required: true },
      { key: 'deviceId', label: 'Registered device ID', type: 'text', required: true },
      { key: 'senderPhone', label: 'Business SIM phone (E.164)', type: 'text', required: true, placeholder: '+919899980802' },
      { key: 'simSubscriptionId', label: 'Current SIM subscription ID', type: 'number', required: true },
      { key: 'webhookSecret', label: 'Webhook signing secret (20+ characters)', type: 'password', secret: true },
      { key: 'webhookSubscriptionId', label: 'Webhook subscription ID', type: 'text' },
      { key: 'inboundEnabled', label: 'Inbound enabled after phone filters verified', type: 'boolean', default: false },
    ],
    usedFor: ['SMS Inbox', 'Lead communication trail', 'SMS reminders'],
    testable: true,
  },
  {
    key: 'gmail_oauth',
    name: 'Gmail CRM · Google OAuth client',
    category: 'email',
    scope: 'platform',
    description: 'हर firm के अपने Gmail Inbox/read और send consent के लिए dedicated OAuth client. Google Sign-In और transactional OTP delivery से अलग।',
    freeTier:
      'Gmail API usage quotas लागू। Production Gmail read scope के लिए Google verification requirements पूरी करनी होंगी; Testing-mode token को production connection न मानें।',
    docsUrl: 'https://developers.google.com/workspace/gmail/api/auth/scopes',
    steps: [
      'Google Cloud project में Gmail API enable करें।',
      'OAuth consent और production verification में gmail.readonly तथा gmail.send घोषित करें। Delete/modify या full-mail scope नहीं चाहिए।',
      'Web application client में callback {API_URL}/api/webhooks/gmail/callback जोड़ें।',
      'Client ID/secret नीचे encrypted save करें। हर Broker Admin अपनी firm में अलग Google consent करेगा।',
    ],
    fields: [
      { key: 'clientId', label: 'Gmail OAuth client ID', type: 'text', required: true },
      { key: 'clientSecret', label: 'Gmail OAuth client secret', type: 'password', secret: true, required: true },
    ],
    usedFor: ['Gmail CRM connection'],
    testable: false,
  },
  {
    key: 'gmail',
    name: 'Gmail · client Inbox',
    category: 'messaging',
    scope: 'organization',
    description: 'अपने business Gmail का client mail trail और replies. केवल linked client conversations sync होंगी; personal/OTP mail CRM में नहीं आएगा।',
    freeTier: 'Existing Gmail account/API quotas. Paid fallback बंद।',
    docsUrl: 'https://developers.google.com/workspace/gmail/api/guides/sending',
    steps: [
      'Broker Admin नीचे Connect Gmail से अपना business mailbox चुनें।',
      'Google read/send consent स्वयं approve करें। अन्य firms को इस mailbox का access नहीं मिलेगा।',
      'Lead की सही client email से conversation खोलें। Sync केवल उसी contact और configured time-window की mail पढ़ेगा; पूरा mailbox import नहीं होगा।',
      'Disconnect करने पर आगे sync/send बंद होगा। पहले का business trail role permissions के अनुसार सुरक्षित रहेगा।',
    ],
    fields: [
      { key: 'mailboxEmail', label: 'Connected mailbox', type: 'email', required: true },
      { key: 'refreshToken', label: 'OAuth refresh token (connection-managed)', type: 'password', secret: true, required: true, setupOptional: true },
      { key: 'clientFingerprint', label: 'OAuth client binding', type: 'text', required: true, setupOptional: true },
    ],
    usedFor: ['Gmail Inbox', 'Client email replies', 'Lead communication history'],
    testable: false,
  },
  // ---------------------------------------------------------------- Auth
  {
    key: 'google_oauth',
    name: 'Google Sign-In',
    category: 'auth',
    scope: 'platform',
    description: 'Website और app पर "Continue with Google" login.',
    freeTier: 'पूरी तरह free',
    docsUrl: 'https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid',
    steps: [
      'https://console.cloud.google.com खोलें → ऊपर project dropdown → "New Project" (नाम: BrokerIQ)।',
      '"APIs & Services" → "OAuth consent screen" → External चुनें → App name, support email, logo भरें → Save → "Publish app"।',
      '"Credentials" → "Create credentials" → "OAuth client ID" → Application type "Web application"।',
      '"Authorized JavaScript origins" में अपनी website का URL डालें (जैसे https://brokeriq.vercel.app और http://localhost:3001)।',
      'Create करने पर जो "Client ID" मिले उसे नीचे "Web client ID" में paste करें।',
      'Android app के लिए: फिर से "OAuth client ID" → type "Android" → Package name com.brokeriq.app और SHA-1 (eas credentials से) → Client ID नीचे "Android client ID" में डालें।',
    ],
    fields: [
      { key: 'webClientId', label: 'Web client ID', type: 'text', required: true, public: true, placeholder: 'xxxx.apps.googleusercontent.com' },
      { key: 'androidClientId', label: 'Android client ID', type: 'text', public: true },
      { key: 'iosClientId', label: 'iOS client ID', type: 'text', public: true },
    ],
    usedFor: ['Google login (web + app)'],
    testable: false,
  },
  // ---------------------------------------------------------------- Storage
  {
    key: 'cloudinary',
    name: 'Cloudinary (Images & Files)',
    category: 'storage',
    scope: 'platform',
    group: 'storage',
    description:
      'Property photos, videos, brochures, KYC documents का upload और fast CDN. (Self-hosted server पर MEDIA_ROOT set हो तो files server की अपनी disk पर compressed + encrypted रहती हैं — तब यह ज़रूरी नहीं।)',
    freeTier: '25 credits/month free (~25GB storage या bandwidth)',
    docsUrl: 'https://cloudinary.com/documentation/how_to_integrate_cloudinary',
    steps: [
      'https://cloudinary.com/users/register_free पर free account बनाइए।',
      'Login के बाद Dashboard (Programmable Media) खोलें।',
      '"Product Environment Credentials" में Cloud name, API Key और API Secret दिखेंगे (Settings → API Keys में भी)।',
      'तीनों नीचे भरें, folder name चाहें तो बदलें, Save → "Test connection"।',
    ],
    fields: [
      { key: 'cloudName', label: 'Cloud name', type: 'text', required: true, public: true },
      { key: 'apiKey', label: 'API key', type: 'text', required: true },
      { key: 'apiSecret', label: 'API secret', type: 'password', required: true, secret: true },
      { key: 'folder', label: 'Folder', type: 'text', default: 'brokeriq' },
    ],
    usedFor: ['Property photos', 'Post property', 'KYC upload', 'Broker logo', 'Listing-book scanner'],
    testable: true,
  },
  {
    key: 's3',
    name: 'S3-compatible storage (R2 / Spaces / AWS)',
    category: 'storage',
    scope: 'platform',
    group: 'storage',
    description: 'Cloudinary का विकल्प — Cloudflare R2 (10GB free), DigitalOcean Spaces या AWS S3.',
    freeTier: 'Cloudflare R2: 10GB storage free, egress free',
    docsUrl: 'https://developers.cloudflare.com/r2/api/s3/tokens/',
    steps: [
      'Cloudflare dashboard → R2 → "Create bucket" (नाम: brokeriq-media)।',
      'Bucket → Settings → "Public access" → r2.dev subdomain enable करें; वह URL "Public base URL" में डालें।',
      'R2 overview → "Manage R2 API Tokens" → "Create API token" → permission "Object Read & Write"।',
      'Access Key ID, Secret Access Key और Endpoint (https://<account-id>.r2.cloudflarestorage.com) नीचे भरें; Region = auto।',
    ],
    fields: [
      { key: 'endpoint', label: 'Endpoint', type: 'url', required: true },
      { key: 'region', label: 'Region', type: 'text', default: 'auto' },
      { key: 'bucket', label: 'Bucket', type: 'text', required: true },
      { key: 'accessKeyId', label: 'Access key ID', type: 'text', required: true },
      { key: 'secretAccessKey', label: 'Secret access key', type: 'password', required: true, secret: true },
      { key: 'publicBaseUrl', label: 'Public base URL', type: 'url', required: true, public: true },
    ],
    usedFor: ['Media uploads (Cloudinary न हो तब)'],
    testable: true,
  },
  // ---------------------------------------------------------------- AI
  {
    key: 'qwen_local',
    name: 'Local Qwen · text AI',
    category: 'ai',
    scope: 'platform',
    description:
      'इसी server के existing text-only Qwen से छोटे reviewed text drafts। Structured extraction अलग semantic-quality approval के बाद ही। Vision/audio/tools उपलब्ध नहीं।',
    freeTier: 'कोई provider शुल्क नहीं। Shared CPU capacity सीमित है; एक BrokerIQ generation, bounded timeout और busy cooldown लागू हैं।',
    docsUrl: 'https://github.com/ggml-org/llama.cpp/tree/master/tools/server',
    steps: [
      'Existing llama.cpp service की health और loaded model पहचानें; दूसरे products की service/config न बदलें।',
      'Endpoint fixed loopback 127.0.0.1:18080 है; browser या बाहरी URL model endpoint नहीं बदल सकता।',
      'Loaded model ID नीचे भरें। Local text provider पहले इस्तेमाल होगा; vision/audio/tools के लिए सक्षम अलग provider चाहिए।',
      'Test connection छोटा text request भेजता है। सफल connection को extraction quality का प्रमाण न मानें। Structured fields खाली रहने पर local JSON extraction बंद रहती है।',
      'केवल100 manually labelled real records और अलग holdout पर critical precision≥95%, recall≥90% और invented critical facts शून्य होने के बाद approved exact model ID तथा evaluation report SHA256 दर्ज करें। Model बदलने पर approval match समाप्त होगा।',
    ],
    fields: [
      { key: 'textModel', label: 'Loaded local model ID', type: 'text', required: true, placeholder: 'qwen2.5-1.5b-instruct' },
      { key: 'apiKey', label: 'Local service API key (if already required)', type: 'password', secret: true },
      { key: 'structuredTextApprovedModel', label: 'Exact model ID approved for structured extraction (otherwise leave blank)', type: 'text' },
      { key: 'structuredEvaluationSha256', label: 'Approved real holdout evaluation report SHA-256', type: 'text' },
    ],
    usedFor: ['Reviewed text drafts', 'Quality-approved structured extraction'],
    testable: true,
  },
  {
    key: 'organic_web_search',
    name: 'Organic web search (Tavily)',
    category: 'leads',
    scope: 'platform',
    description: 'Find Gurugram source links for Organic Supply and Demand. Use the free Researcher plan and keep pay-as-you-go off.',
    freeTier: '1,000 search credits per month on the Researcher plan',
    docsUrl: 'https://docs.tavily.com/documentation/api-reference/endpoint/search',
    steps: [
      'Create a Tavily Researcher account at app.tavily.com.',
      'Leave pay-as-you-go disabled and create an API key.',
      'Save the key here and enable public source search in the Organic Automation workflow.',
    ],
    fields: [{ key: 'apiKey', label: 'API key', type: 'password', required: true, secret: true }],
    usedFor: ['Organic source discovery'],
    testable: true,
  },
  {
    key: 'openrouter',
    name: 'OpenRouter AI (free open-source models)',
    category: 'ai',
    scope: 'platform',
    group: 'ai',
    description:
      'एक key से कई free open-source models (Llama, DeepSeek, Qwen, Gemini) — एक model busy हो तो अगला अपने-आप। Scanner, lead summary, assistant, description writer.',
    freeTier: 'Free models (":free") — बिना credit card; rate limits के अंदर ₹0',
    docsUrl: 'https://openrouter.ai/docs/quickstart',
    steps: [
      'https://openrouter.ai पर Google/GitHub/email से sign up करें।',
      'ऊपर-दाएँ menu → "Keys" → "Create Key" → नाम BrokerIQ → key copy करें (sk-or-…)।',
      'Key नीचे paste करें। Models default free हैं — "Test" दबाने पर अभी के free models की list दिखेगी; चाहें तो नाम बदलें।',
      'Scanner register context में selected sector, house-number first column, SFD/FFD और GF/FF/SF/TF rules लागू करता है। Extracted values review करके save करें।',
      'सभी configured OpenRouter models free होने चाहिए। एक model busy हो तो दूसरा configured free model चलता है। 1,000 daily upstream requests की सीमा में retries भी गिने जाते हैं।',
      'Settings → Privacy में "Free model training" वाली शर्तें पढ़ लें (free models अपने providers की policy पर चलते हैं)।',
    ],
    fields: [
      { key: 'apiKey', label: 'API key', type: 'password', required: true, secret: true, placeholder: 'sk-or-v1-...' },
      { key: 'textModel', label: 'Text model', type: 'text', default: 'openrouter/free' },
      {
        key: 'fallbackModels',
        label: 'Backup text models (comma)',
        type: 'text',
        default: '',
      },
      { key: 'visionModel', label: 'Vision model (scanner)', type: 'text', default: 'openrouter/free' },
      {
        key: 'visionFallbackModels',
        label: 'Backup vision models (comma)',
        type: 'text',
        default: '',
      },
      { key: 'disableReasoning', label: 'Disable optional reasoning on models that support it', type: 'boolean', default: false },
    ],
    usedFor: ['AI scanner', 'Lead summary', 'Reply suggestions', 'Description writer', 'AI assistant'],
    testable: true,
  },
  {
    key: 'groq',
    name: 'Groq AI',
    category: 'ai',
    scope: 'platform',
    group: 'ai',
    description: 'Listing-book scanner (photo → listings), lead summary, reply suggestions, property description writer.',
    freeTier: 'Free tier with generous daily limits',
    docsUrl: 'https://console.groq.com/docs/quickstart',
    steps: [
      'https://console.groq.com पर Google/email से login करें।',
      'बाएँ menu में "API Keys" → "Create API Key" → नाम BrokerIQ → key copy करें (दोबारा नहीं दिखेगी)।',
      'Key नीचे paste करें। Models default ठीक हैं; Groq के "Models" page से नए model नाम बदल सकते हैं।',
    ],
    fields: [
      { key: 'apiKey', label: 'API key', type: 'password', required: true, secret: true, placeholder: 'gsk_...' },
      { key: 'textModel', label: 'Text model', type: 'text', default: 'llama-3.3-70b-versatile' },
      { key: 'visionModel', label: 'Vision model (scanner)', type: 'text', default: 'meta-llama/llama-4-scout-17b-16e-instruct' },
    ],
    usedFor: ['AI scanner', 'Lead summary', 'Reply suggestions', 'Description writer', 'Lead scoring'],
    testable: true,
  },
  {
    key: 'gemini',
    name: 'Google Gemini AI',
    category: 'ai',
    scope: 'platform',
    group: 'ai',
    description: 'Groq का backup AI provider (vision + text).',
    freeTier: 'Google AI Studio free tier',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/api-key',
    steps: [
      'https://aistudio.google.com खोलें और Google account से login करें।',
      '"Get API key" → "Create API key" → project चुनें → key copy करें।',
      'Key नीचे paste करें, Save → Test।',
    ],
    fields: [
      { key: 'apiKey', label: 'API key', type: 'password', required: true, secret: true },
      { key: 'model', label: 'Model', type: 'text', default: 'gemini-2.5-flash' },
    ],
    usedFor: ['AI features (Groq न हो तब)'],
    testable: true,
  },
  // ---------------------------------------------------------------- Payments
  {
    key: 'stripe_project_bookings',
    name: 'Stripe Connect · project bookings',
    category: 'payments',
    scope: 'platform',
    description: 'Booking payments go directly to the project seller’s verified Stripe Connected Account.',
    freeTier: 'Stripe offers test mode. Live availability depends on account approval and processing fees.',
    docsUrl: 'https://docs.stripe.com/connect/direct-charges',
    steps: [
      'Stripe Connect में approved seller account जोड़ें। Sandbox में test account इस्तेमाल करें।',
      'Connected-account webhook events checkout.session.completed और checkout.session.expired को API के /webhooks/project-booking-stripe path पर भेजें।',
      'Mode, secret और webhook signing secret save करें। Super Admin project के लिए verified seller account चुने।',
    ],
    fields: [
      {
        key: 'mode',
        label: 'Stripe mode',
        type: 'select',
        required: true,
        default: 'sandbox',
        options: [
          { label: 'Sandbox', value: 'sandbox' },
          { label: 'Live', value: 'live' },
        ],
      },
      { key: 'secretKey', label: 'Connect platform secret', type: 'password', required: true, secret: true },
      { key: 'webhookSecret', label: 'Connect webhook signing secret', type: 'password', required: true, secret: true },
      { key: 'sandboxBuyerEmail', label: 'BrokerIQ sandbox buyer email', type: 'email' },
    ],
    usedFor: ['New project booking checkout and seller reconciliation'],
    testable: false,
  },
  {
    key: 'stripe_test',
    name: 'Stripe (test mode)',
    category: 'payments',
    scope: 'platform',
    description: 'Broker subscriptions के लिए sandbox checkout और signed test webhooks. Live charging बंद है। Historical Razorpay payments सुरक्षित हैं।',
    freeTier: 'Stripe sandbox/test mode — कोई वास्तविक charge नहीं',
    docsUrl: 'https://docs.stripe.com/checkout/fulfillment',
    steps: [
      'Stripe Dashboard में sandbox/test mode चुनें; Developers → API keys से sk_test_ secret key लें। Live key स्वीकार नहीं होगी।',
      'Test-mode event destination बनाएँ → URL: ' + API + '/api/billing/stripe/test/webhook',
      'Events चुनें: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired।',
      'उसी test endpoint का whsec_ signing secret नीचे जोड़ें; Stripe CLI और Dashboard endpoint के secrets अलग होते हैं।',
      'Save → Test connection केवल test balance पढ़ता है। Checkout पर केवल Stripe की sandbox test payment details प्रयोग करें।',
      'Browser के वापस आने से subscription paid नहीं बनता; signed webhook और server amount/currency verification के बाद ही plan लागू होगा।',
    ],
    fields: [
      {
        key: 'secretKey',
        label: 'Test secret key',
        type: 'password',
        required: true,
        secret: true,
        placeholder: 'sk_test_...',
        help: 'केवल sandbox/test secret key; live keys बंद हैं।',
      },
      { key: 'webhookSecret', label: 'Test webhook signing secret', type: 'password', required: true, secret: true, placeholder: 'whsec_...' },
    ],
    usedFor: ['Test-only broker subscription checkout', 'Signed, replay-safe test payment confirmation'],
    testable: true,
  },
  {
    key: 'razorpay',
    name: 'Razorpay',
    category: 'payments',
    scope: 'platform',
    description: 'Broker subscriptions, listing boosts और invoices के payments.',
    freeTier: 'कोई monthly fee नहीं — सिर्फ per-transaction charge',
    docsUrl: 'https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/',
    steps: [
      'https://dashboard.razorpay.com पर account बनाइए (शुरुआत Test mode में)।',
      'Account & Settings → "API Keys" → "Generate Key" → Key ID और Key Secret copy करें।',
      'Account & Settings → "Webhooks" → "Add New Webhook" → URL: ' + API + '/api/billing/razorpay/webhook',
      'Webhook का Secret खुद बनाइए (कोई भी लंबा password) और events चुनें: payment.captured, payment.failed, order.paid।',
      'KYC पूरा होने के बाद Live mode की keys से यही दोबारा भरें।',
    ],
    fields: [
      { key: 'keyId', label: 'Key ID', type: 'text', required: true, public: true, placeholder: 'rzp_test_...' },
      { key: 'keySecret', label: 'Key secret', type: 'password', required: true, secret: true },
      { key: 'webhookSecret', label: 'Webhook secret', type: 'password', required: true, secret: true },
    ],
    usedFor: ['Broker subscription checkout', 'Listing boosts'],
    testable: true,
  },
  // ---------------------------------------------------------------- Messaging
  {
    key: 'whatsapp_platform',
    name: 'WhatsApp Cloud API (Platform number)',
    category: 'messaging',
    scope: 'platform',
    description: 'BrokerIQ का अपना WhatsApp number — जिन brokers ने अपना number नहीं जोड़ा उनके लिए fallback और platform alerts.',
    freeTier: 'User के message के 24 घंटे के अंदर service replies. Meta की उपलब्ध free allowance और current rates लागू होते हैं',
    docsUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started',
    steps: [
      'https://developers.facebook.com → "My Apps" → "Create App" → use case "Other" → type "Business"।',
      'App dashboard में "WhatsApp" product add करें → "API Setup" खोलें।',
      '"Phone number ID" और "WhatsApp Business Account ID" copy करके नीचे भरें।',
      '"Add phone number" से अपना business number जोड़ें और OTP से verify करें (वह number WhatsApp app पर active नहीं होना चाहिए)।',
      'Permanent token: business.facebook.com → Business Settings → Users → "System users" → Add (Admin) → "Assign assets" में app और WhatsApp account (Full control) → "Generate new token" → permissions whatsapp_business_messaging + whatsapp_business_management → Expiry "Never"।',
      'App settings → Basic → "App Secret" copy करें।',
      'WhatsApp → Configuration → Webhook: Callback URL ' +
        API +
        '/api/webhooks/whatsapp/platform और Verify token नीचे वाला → "messages" field subscribe करें।',
    ],
    fields: [
      { key: 'phoneNumberId', label: 'Phone number ID', type: 'text', required: true },
      { key: 'businessAccountId', label: 'WhatsApp Business Account ID', type: 'text', required: true },
      { key: 'accessToken', label: 'Permanent access token', type: 'password', required: true, secret: true },
      { key: 'appSecret', label: 'App secret', type: 'password', secret: true, help: 'Webhook signature verify करने के लिए' },
      { key: 'verifyToken', label: 'Webhook verify token', type: 'text', required: true, help: 'कोई भी random string — यही Meta में डालनी है' },
      { key: 'displayPhone', label: 'Display phone number', type: 'text', public: true, placeholder: '+91 98xxxxxxx' },
    ],
    usedFor: ['Platform WhatsApp alerts', 'Fallback for brokers'],
    testable: true,
  },
  {
    key: 'whatsapp',
    name: 'My WhatsApp Business number',
    category: 'messaging',
    scope: 'organization',
    description: 'आपके अपने WhatsApp Business number से leads को automatic messages, team inbox और templates.',
    freeTier: 'User के message के 24 घंटे के अंदर service replies. Meta की उपलब्ध free allowance और current rates लागू होते हैं',
    docsUrl: 'https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users',
    steps: [
      'अगर नंबर अभी WhatsApp Business app में चलता है, तो उसे app में चालू रखें। Existing app के लिए Meta का supported Coexistence onboarding चाहिए; इसकी eligibility और provider requirements पहले जाँचें।',
      'Existing app को delete/disconnect करके या सामान्य "Add phone number" में migrate करके connection पूरा न करें। Coexistence का विकल्प न मिले तो आगे न बढ़ें; नीचे credentials केवल पहले से provision हुए API account के लिए हैं।',
      'अपने मौजूदा Meta business/app और WhatsApp API assets इस्तेमाल करें। नया API-only नंबर हो तो Meta API Setup का सामान्य verification रास्ता इस्तेमाल कर सकते हैं।',
      '"Phone number ID" और "WhatsApp Business Account ID" नीचे भरें।',
      'Permanent token: business.facebook.com → Business Settings → Users → System users → Add (Admin) → Assign assets (App + WhatsApp account, Full control) → Generate token (whatsapp_business_messaging, whatsapp_business_management, Expiry: Never)।',
      'App settings → Basic → "App Secret" नीचे भरें।',
      'Save करने के बाद इस page पर दिख रहा Webhook URL और Verify token, Meta में WhatsApp → Configuration → Webhook में डालें और "messages" subscribe करें।',
    ],
    fields: [
      { key: 'phoneNumberId', label: 'Phone number ID', type: 'text', required: true },
      { key: 'businessAccountId', label: 'WhatsApp Business Account ID', type: 'text', required: true },
      { key: 'accessToken', label: 'Permanent access token', type: 'password', required: true, secret: true },
      { key: 'appSecret', label: 'App secret', type: 'password', secret: true },
      { key: 'displayPhone', label: 'Display phone number', type: 'text', placeholder: '+91 98xxxxxxx' },
    ],
    usedFor: ['Auto WhatsApp replies to new leads', 'Team WhatsApp inbox', 'Templates & drip campaigns'],
    testable: true,
  },
  {
    key: 'meta_pages',
    name: 'Facebook Page + Instagram auto-post',
    category: 'messaging',
    scope: 'organization',
    description: 'नई listing live होते ही उसकी photo और details आपके अपने Facebook Page और Instagram business account पर अपने-आप post होती हैं।',
    freeTier: 'Free (आपके अपने Page/Instagram पर; Meta कोई पैसा नहीं लेता)',
    docsUrl: 'https://developers.facebook.com/docs/pages-api/posts',
    steps: [
      'Instagram को Professional (Business) account बनाएँ और उसे अपने Facebook Page से जोड़ें (Instagram → Settings → Accounts Center)।',
      'https://developers.facebook.com → "My Apps" → "Create App" → type "Business" बनाएँ (पहले से WhatsApp वाला app हो तो वही चलेगा)।',
      'business.facebook.com → Business Settings → Users → System users → Admin user → "Assign assets" में अपना Page और Instagram account दें (Full control)।',
      '"Generate token" → वही app → permissions: pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish → Expiry "Never" → token copy करें।',
      'Page ID: Facebook Page → About → Page transparency (या Page settings) में मिलेगा। Instagram user ID: Graph API Explorer में GET /<Page ID>?fields=instagram_business_account।',
      'नीचे भरें → Save → "Test connection"। फिर Broker → Settings → "नई listings अपने-आप post करें" ON करें।',
      'नोट: अगर Meta app "Development" mode में है तो posts सिर्फ़ app admins को दिखेंगे — app को "Live" करें (App Review सिर्फ़ दूसरों के Pages के लिए चाहिए, अपने के लिए नहीं)।',
    ],
    fields: [
      { key: 'pageId', label: 'Facebook Page ID', type: 'text', required: true },
      { key: 'accessToken', label: 'Page / system-user access token', type: 'password', required: true, secret: true },
      { key: 'igUserId', label: 'Instagram business user ID (optional)', type: 'text', help: 'खाली छोड़ें तो सिर्फ़ Facebook पर post होगा' },
    ],
    usedFor: ['Facebook Page auto-post', 'Instagram auto-post'],
    testable: true,
  },
  {
    key: 'buffer_oauth',
    name: 'Social publishing OAuth client',
    category: 'messaging',
    scope: 'platform',
    description: 'BrokerIQ के लिए Buffer OAuth app. हर firm अपने social channels को अलग consent से connect करती है।',
    freeTier: 'Buffer Free में API, 3 channels और 10 queued posts/channel; provider limits लागू हैं। कोई automatic paid upgrade नहीं।',
    docsUrl: 'https://developers.buffer.com/guides/building-apps.html',
    steps: [
      'Buffer Free account → Settings → API → App Clients में BrokerIQ private client बनाएँ।',
      'Scopes: account:read, posts:read, posts:write, assets:read, assets:write, offline_access.',
      'Redirect URL: API public origin के बाद /api/webhooks/social/buffer/callback रखें। HTTPS आवश्यक है।',
      'Client ID और secret यहाँ सुरक्षित save करें। Firm Admin Social publishing में Connect से अपना account authorize करेगा।',
    ],
    fields: [
      { key: 'clientId', label: 'OAuth client ID', type: 'text', required: true },
      { key: 'clientSecret', label: 'OAuth client secret', type: 'password', secret: true, required: true },
    ],
    usedFor: ['Free social publishing connection'],
    testable: false,
  },
  {
    key: 'buffer',
    name: 'Social publishing connection',
    category: 'messaging',
    scope: 'organization',
    description: 'Social publishing में Connect से अपनी firm का Buffer account और organization चुनें।',
    freeTier: 'Free account: अधिकतम 3 channels, 10 scheduled posts/channel. Quotas या provider requirements होने पर publishing pause होगी।',
    docsUrl: 'https://buffer.com/pricing',
    steps: [
      'BrokerIQ → Social publishing खोलें। Connect account से authorize करें और अपनी organization चुनें।',
      'Social passwords या tokens chat में न भेजें। Approved posts ही provider को भेजे जाएँगे।',
    ],
    fields: [],
    usedFor: ['Firm-owned social channels'],
    testable: false,
  },
  {
    key: 'metricool',
    name: 'Metricool — firm social publishing',
    category: 'messaging',
    scope: 'organization',
    description: 'अपनी firm के Metricool brands पर reviewed social drafts और publishing के लिए account connection।',
    freeTier: 'Metricool API के लिए आपकी firm का Advanced या Custom plan चाहिए; BrokerIQ कोई provider subscription नहीं खरीदता।',
    docsUrl: 'https://help.metricool.com/basic-guide-for-api-integration-r97af',
    steps: [
      'अपनी firm के API-enabled Metricool account में Account Settings → API खोलें। Advanced या Custom plan पर API access मिलता है।',
      'API token नीचे के secret field में भरें। Token को chat, captions, media URLs या screenshots में न भेजें।',
      'Metricool में अपना account userId खोलें और नीचे भरें। हर firm अपने ही account credentials रखती है।',
      'Social Publishing में account connection verify होने पर केवल server-verified brands चुनें। दूसरे account का brandId manually भरकर publishing access नहीं मिलता।',
      'यह setup connection fields रखता है; publishing/approval workflow अलग review और module activation के बाद उपलब्ध होगा। Existing Meta auto-post और photo branding पहले जैसे रहेंगे।',
    ],
    fields: [
      { key: 'apiToken', label: 'Metricool API token', type: 'password', required: true, secret: true },
      { key: 'userId', label: 'Metricool account user ID', type: 'text', required: true },
    ],
    usedFor: ['Firm-owned social brands', 'Social publishing drafts and approvals'],
    testable: false,
  },
  // ---------------------------------------------------------------- Lead sources (broker)
  {
    key: 'email_inbox',
    name: 'Portal leads via Email (Housing · 99acres · MagicBricks)',
    category: 'leads',
    scope: 'organization',
    description: 'Housing.com, 99acres, MagicBricks, NoBroker की lead emails आपके inbox से अपने-आप पढ़कर leads बनाता है (हर 2 मिनट)।',
    freeTier: 'Free',
    docsUrl: 'https://support.google.com/mail/answer/185833',
    steps: [
      'जिस email पर Housing / 99acres / MagicBricks की lead emails आती हैं, वही इस्तेमाल करें (portal की profile में यही email हो)।',
      'Gmail: Settings (⚙) → "See all settings" → "Forwarding and POP/IMAP" → "Enable IMAP" → Save।',
      'Google Account → Security → 2-Step Verification ON करें → "App passwords" → नया password (नाम BrokerIQ) बनाएँ।',
      'नीचे Host imap.gmail.com, Port 993, Email और 16-अक्षर वाला App password भरें।',
      'कौन-से portals पढ़ने हैं वो चुनें → Save → "Test connection" → "Sync now"।',
      'Outlook/Zoho के लिए उनका IMAP host (outlook.office365.com / imap.zoho.in) इस्तेमाल करें।',
    ],
    fields: [
      { key: 'host', label: 'IMAP host', type: 'text', required: true, default: 'imap.gmail.com' },
      { key: 'port', label: 'Port', type: 'number', required: true, default: 993 },
      { key: 'secure', label: 'SSL', type: 'boolean', default: true },
      { key: 'user', label: 'Email', type: 'email', required: true },
      { key: 'pass', label: 'App password', type: 'password', required: true, secret: true },
      { key: 'portals', label: 'Portals', type: 'text', default: 'HOUSING,ACRES99,MAGICBRICKS,NOBROKER', help: 'Comma separated' },
    ],
    usedFor: ['Housing.com leads', '99acres leads', 'MagicBricks leads', 'NoBroker leads'],
    testable: true,
  },
  {
    key: 'housing_api',
    name: 'Housing.com Lead API (direct)',
    category: 'leads',
    scope: 'organization',
    description: 'Housing.com के CRM Lead API से आपकी leads सीधे BrokerIQ में (हर 5 मिनट)। Email की ज़रूरत नहीं।',
    freeTier: 'Housing के paid broker/builder accounts के साथ मिलता है',
    docsUrl: 'https://housing.com',
    steps: [
      'Housing.com पर अपने account manager / support से "CRM Lead API integration" माँगें। वे आपको Profile ID और Encryption Key देंगे।',
      'Profile ID और Encryption Key नीचे भरें। Key यहाँ encrypted रहती है — इसे किसी और के साथ share न करें।',
      'Account type चुनें: Broker (flats / PG listings) या Builder (projects)।',
      'Save → "Test connection" → "अभी sync करें"। उसके बाद हर 5 मिनट में नई leads अपने-आप आएँगी।',
      'नई lead को तुरंत WhatsApp पर जवाब भेजने के लिए Automations में "Welcome WhatsApp" rule चालू रखें।',
    ],
    fields: [
      { key: 'profileId', label: 'Profile ID', type: 'text', required: true, help: 'Housing से मिली unique ID' },
      { key: 'encryptionKey', label: 'Encryption Key', type: 'password', required: true, secret: true },
      {
        key: 'accountType',
        label: 'Account type',
        type: 'select',
        default: 'broker',
        options: [
          { label: 'Broker (flats / PG)', value: 'broker' },
          { label: 'Builder (projects)', value: 'builder' },
        ],
      },
      { key: 'listingIds', label: 'Flat / project IDs (optional)', type: 'text', help: 'सिर्फ़ इन listings की leads चाहिए तो comma से अलग IDs डालें' },
    ],
    usedFor: ['Housing.com leads (direct API)'],
    testable: true,
  },
  {
    key: 'exotel',
    name: 'Exotel — click-to-call & call tracking',
    category: 'messaging',
    scope: 'organization',
    description:
      'Lead पर एक tap से call: पहले आपका phone बजेगा, फिर client से जुड़ेगा। हर call (duration, recording) lead की timeline में, और incoming calls से नई leads।',
    freeTier: 'Exotel का अपना plan (per-minute charges)',
    docsUrl: 'https://developer.exotel.com/api/make-a-call-api',
    steps: [
      'my.exotel.com में login करें → Settings → API Settings से API Key, API Token और Account SID copy करें।',
      'आपका Exotel virtual number (ExoPhone) भी नीचे डालें — client को यही number दिखेगा।',
      'API subdomain: Singapore cluster के लिए api.exotel.com, Mumbai के लिए api.in.exotel.com।',
      'Call recording चालू करने से पहले Exotel flow में "यह call record हो सकती है" वाली greeting ज़रूर लगाएँ (client की सहमति ज़रूरी है)।',
      'Incoming calls से leads: Exotel App Bazaar में flow बनाएँ → "Connect" applet → "Dial whom: dynamic URL" में इस page पर दिखने वाला Connect URL डालें।',
      'अलग-अलग portals के लिए अलग ExoPhone हों तो "Source mapping" में लिखें, जैसे 08047112345=HOUSING (हर line पर एक)।',
    ],
    fields: [
      { key: 'accountSid', label: 'Account SID', type: 'text', required: true },
      { key: 'apiKey', label: 'API Key', type: 'text', required: true },
      { key: 'apiToken', label: 'API Token', type: 'password', required: true, secret: true },
      {
        key: 'subdomain',
        label: 'API subdomain',
        type: 'select',
        default: 'api.exotel.com',
        options: [
          { label: 'api.exotel.com (Singapore)', value: 'api.exotel.com' },
          { label: 'api.in.exotel.com (Mumbai)', value: 'api.in.exotel.com' },
        ],
      },
      { key: 'exoPhone', label: 'ExoPhone (caller ID)', type: 'text', required: true, placeholder: '08047112345' },
      { key: 'record', label: 'Calls record करें', type: 'boolean', default: false },
      {
        key: 'sourceMap',
        label: 'Source mapping (optional)',
        type: 'textarea',
        placeholder: '08047112345=HOUSING',
        help: 'ExoPhone=SOURCE — HOUSING, ACRES99, MAGICBRICKS, NOBROKER, FACEBOOK, WEBSITE',
      },
    ],
    usedFor: ['Click-to-call', 'Call recordings', 'Incoming call leads'],
    testable: true,
  },
  {
    key: 'meta_leads',
    name: 'Facebook & Instagram Lead Ads',
    category: 'leads',
    scope: 'organization',
    description: 'आपके Facebook/Instagram lead-form ads की leads तुरंत BrokerIQ में।',
    freeTier: 'Free',
    docsUrl: 'https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving',
    steps: [
      'developers.facebook.com पर Business type app बनाइए (WhatsApp वाला app भी चलेगा)।',
      'App में "Webhooks" product जोड़ें → object "Page" चुनें → Callback URL और Verify token इस page पर Save के बाद दिखेंगे → field "leadgen" subscribe करें।',
      'Graph API Explorer (developers.facebook.com/tools/explorer) में अपना app चुनें → "Get Page Access Token" → permissions: pages_show_list, pages_read_engagement, pages_manage_metadata, leads_retrieval।',
      'Token को Access Token Debugger में "Extend" करके long-lived token बनाइए और नीचे भरें, साथ में Page ID भी।',
      'Save करते ही BrokerIQ आपकी page को app से subscribe कर देगा।',
    ],
    fields: [
      { key: 'pageId', label: 'Facebook Page ID', type: 'text', required: true },
      { key: 'pageAccessToken', label: 'Page access token (long-lived)', type: 'password', required: true, secret: true },
      { key: 'appSecret', label: 'App secret', type: 'password', secret: true },
    ],
    usedFor: ['Facebook/Instagram lead ads'],
    testable: true,
  },
  // ---------------------------------------------------------------- Maps / Push / Monitoring
  {
    key: 'maptiler',
    name: 'MapTiler (Maps)',
    category: 'maps',
    scope: 'platform',
    description: 'Website और app के sundar maps (बिना key के OpenStreetMap default tiles चलते हैं)।',
    freeTier: '100,000 map loads/month free',
    docsUrl: 'https://docs.maptiler.com/cloud/api/authentication-key/',
    steps: [
      'https://cloud.maptiler.com/auth/widget?next=/ पर free account बनाइए।',
      'Account → "API keys" → default key copy करें (चाहें तो allowed origins में अपनी website जोड़ें)।',
      'Key नीचे paste करें।',
    ],
    fields: [
      { key: 'apiKey', label: 'API key', type: 'text', required: true, public: true },
      { key: 'style', label: 'Map style', type: 'text', default: 'streets-v2', public: true },
    ],
    usedFor: ['Map search', 'Locality maps', 'Property location'],
    testable: false,
  },
  {
    key: 'expo_push',
    name: 'Push notifications (Expo)',
    category: 'push',
    scope: 'platform',
    description: 'Mobile app पर नई lead, reminders और messages की push notifications.',
    freeTier: 'Free',
    docsUrl: 'https://docs.expo.dev/push-notifications/fcm-credentials/',
    steps: [
      'https://expo.dev पर free account बनाइए और mobile app को eas init से project से जोड़ें।',
      'Firebase console (console.firebase.google.com) → project बनाइए → Android app (package com.brokeriq.app) जोड़ें → google-services.json download करके apps/mobile में रखें।',
      'Firebase → Project settings → Service accounts → "Generate new private key" → यह JSON "eas credentials" → Android → FCM V1 में upload करें।',
      'expo.dev → Account settings → Access tokens → "Create token" → नीचे paste करें (Enhanced push security के लिए; वैकल्पिक)।',
    ],
    fields: [{ key: 'accessToken', label: 'Expo access token (optional)', type: 'password', secret: true }],
    usedFor: ['Mobile push notifications'],
    testable: false,
  },
  {
    key: 'sentry',
    name: 'Sentry (Error monitoring)',
    category: 'monitoring',
    scope: 'platform',
    description: 'Production errors की तुरंत जानकारी।',
    freeTier: '5,000 errors/month free',
    docsUrl: 'https://docs.sentry.io/concepts/key-terms/dsn-explainer/',
    steps: [
      'https://sentry.io पर free account बनाइए → "Create project" → Node.js।',
      'Settings → Projects → project → "Client Keys (DSN)" → DSN copy करके नीचे भरें।',
    ],
    fields: [{ key: 'dsn', label: 'DSN', type: 'url', required: true }],
    usedFor: ['Error tracking'],
    testable: false,
  },
];

export const INTEGRATION_MAP: Record<string, IntegrationDef> = Object.fromEntries(INTEGRATIONS.map((i) => [i.key, i]));

export function getIntegration(key: string): IntegrationDef | undefined {
  return INTEGRATION_MAP[key];
}

export function settingsPathFor(def: Pick<IntegrationDef, 'key' | 'scope'>): string {
  if (def.key === 'buffer') return '/broker/social';
  return def.scope === 'platform' ? `/admin/settings/integrations?key=${def.key}` : `/broker/connectors?key=${def.key}`;
}

/** Fill {API_URL} placeholders in steps */
export function renderSteps(def: IntegrationDef, apiUrl: string): string[] {
  return def.steps.map((s) => s.split(API).join(apiUrl.replace(/\/$/, '')));
}
