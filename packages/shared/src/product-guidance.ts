export type GuidanceStep = { title: string; description: string; target?: string };
export function productGuidance(path: string): { key: string; title: string; steps: GuidanceStep[] } {
  if (/inbox|\/wa(?:\/|$)|\/chat(?:\/|$)|messages/.test(path))
    return {
      key: 'inbox',
      title: 'Your conversations, organised',
      steps: [
        {
          title: 'Choose a channel',
          description: 'WhatsApp, Website chat, SMS and Gmail keep their own conversation histories. Available channels follow your account permissions.',
          target: '.inbox-channel-tabs',
        },
        {
          title: 'Find the conversation',
          description: 'Use search, unread and your private folders to find a chat. Select a conversation to open its message history.',
          target: '.inbox-conversations',
        },
        {
          title: 'Review before sending',
          description: 'Write a draft, attach permitted media or use available voice and AI draft tools. Review every message and press Send yourself.',
          target: '[data-thread-composer]',
        },
      ],
    };
  if (/inventory.*(?:new|edit)|inventory-edit|requirement.*(?:new|edit)|requirement-edit|post-property/.test(path))
    return {
      key: 'editor',
      title: 'Complete the record at your pace',
      steps: [
        {
          title: 'Start with the facts',
          description: 'Use the existing contact, address and property fields. Keep unknown details empty rather than guessing.',
          target: 'main input',
        },
        {
          title: 'Check the details',
          description: 'Use date, area and budget controls, then review additional fields and any media. Required fields are shown in the form.',
          target: 'main form',
        },
        {
          title: 'Review and save',
          description: 'Read the validation messages, check the current record and use the existing Save or Submit action. This tour does not submit anything.',
          target: '.workspace-savebar',
        },
      ],
    };
  if (/team|invite|permissions/.test(path))
    return {
      key: 'team',
      title: 'Team access, under your control',
      steps: [
        {
          title: 'Choose the member',
          description: 'Open the existing team member or invitation form. Check the person and role before editing access.',
          target: 'main',
        },
        {
          title: 'Review each permission',
          description: 'Module access, export and temporary detail updates are separate permissions. Unchecked permissions stay restricted.',
        },
        {
          title: 'Confirm deliberately',
          description: 'Review your selected permissions and duration before saving. The tour never sends invitations or grants access.',
        },
      ],
    };
  if (/dashboard|overview|^\/broker\/?$|^\/admin\/?$|account\/?$/.test(path))
    return {
      key: 'dashboard',
      title: 'Make the next step clear',
      steps: [
        {
          title: 'Your current picture',
          description: 'These metrics use your existing permitted data. Current snapshots and reporting-period activity are labelled separately.',
          target: '.dashboard-metrics',
        },
        {
          title: 'Explore real activity',
          description: 'Choose a reporting period and open chart data to inspect the underlying records. Empty charts mean no recorded activity in that scope.',
          target: '.dashboard-charts',
        },
        {
          title: 'Take action',
          description: 'Open an available record or module from your workspace. Access follows your role; the tour does not change your data.',
          target: '.workspace-content',
        },
      ],
    };
  if (/capture|scanner|pdf|import/.test(path))
    return {
      key: 'capture',
      title: 'Capture, then review',
      steps: [
        {
          title: 'Choose your source',
          description: 'Use the available camera, file picker or PDF import control. Grant camera access only when you choose to capture.',
        },
        {
          title: 'Review the extraction',
          description: 'Check source text, amounts, dates and property details. Missing or uncertain information needs your review.',
        },
        {
          title: 'Accept deliberately',
          description: 'Use the existing review and approval actions. Original sources remain available; the tour never imports or approves records.',
        },
      ],
    };
  return {
    key: 'workspace',
    title: 'A quick look around BrokerIQ',
    steps: [
      {
        title: 'Your workspace',
        description: 'Your current screen and navigation show the modules available to your account. Your existing data stays in its own firm and role scope.',
        target: 'main',
      },
      { title: 'Find what you need', description: 'Use the screen search, filters and available actions. Open a record for its details; return using Back.' },
      {
        title: 'Help is always here',
        description: 'Replay Product Tour from the help button or More menu. Change language or theme in your existing settings. You can skip any tour.',
      },
    ],
  };
}
