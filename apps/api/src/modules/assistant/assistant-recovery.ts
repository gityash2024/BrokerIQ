import { HttpException } from '@nestjs/common';
import type { Tool } from './tools';

/** Only provider failures qualify. Authentication, permissions and business-plan errors still propagate. */
export function isAiTemporarilyUnavailable(error: unknown) {
  if (!(error instanceof HttpException)) return false;
  const body = error.getResponse();
  return typeof body === 'object' && body !== null && 'code' in body && ['RATE_LIMITED', 'INTEGRATION_FAILED'].includes(String(body.code));
}

/** Deliberately narrow, read-only intents; a write request can never become a recovery action. */
export function workspaceReadIntent(question: string): { tool: string; args: Record<string, string> } | undefined {
  const q = question
    .trim()
    .toLowerCase()
    .replace(/[?.!।]+$/, '')
    .trim();
  if (/^(?:today'?s agenda|show (?:me )?today'?s agenda|आज का agenda (?:बताओ|दिखाओ)|आज के follow[ -]?ups|aaj ka agenda(?: batao)?)$/.test(q))
    return { tool: 'todays_agenda', args: {} };
  if (/^(?:show (?:me )?hot leads|hot leads(?: दिखाओ| batao)?|गरम leads दिखाओ)$/.test(q)) return { tool: 'search_leads', args: { view: 'hot' } };
}

export function asksAssistantHelp(question: string) {
  return /^(?:hi|hello|help|what (?:can you do(?: for me)?|you can do(?: for me)?)|how can you help(?: me)?|आप क्या कर सकते हैं|आप क्या कर सकते हो|क्या मदद कर सकते हो|तुम क्या कर सकते हो)[?.!।\s]*$/i.test(
    question.trim(),
  );
}

/** Built from the already-filtered tool set; never advertise an action the current role cannot use. */
export function workspaceHelp(tools: Tool[], hindi: boolean) {
  const names = new Set(tools.map((tool) => tool.name));
  const capabilities = [
    names.has('todays_agenda') && (hindi ? 'आज के follow-ups और site visits देखना' : "Check today's follow-ups and site visits"),
    names.has('search_leads') && (hindi ? 'अपनी पहुँच वाली CRM leads खोजना' : 'Find CRM leads you can access'),
    names.has('search_inventory') && (hindi ? 'आपकी पहुँच वाली inventory खोजना' : 'Find inventory you can access'),
    (names.has('search_properties') || names.has('search_rentals')) && (hindi ? 'Properties खोजना' : 'Search properties'),
    names.has('owner_properties') && (hindi ? 'अपनी linked properties देखना' : 'View your linked properties'),
    names.has('moderation_queue') && (hindi ? 'Listing review queue देखना' : 'View the listing review queue'),
    names.has('my_workspace') && (hindi ? 'अपने account और firm की जानकारी देखना' : 'Check your account and firm'),
    tools.some((tool) => tool.write) &&
      (hindi ? 'अनुमति वाले बदलाव तैयार करना; लागू करने से पहले आपकी पुष्टि लेना' : 'Prepare permitted changes and ask before applying them'),
  ].filter(Boolean);
  return (
    (hindi ? '**मैं इनमें मदद कर सकता हूँ:**' : '**I can help with:**') +
    '\n\n' +
    (capabilities.length
      ? capabilities.map((item) => '• ' + item).join('\n')
      : hindi
        ? 'अपने Admin से assistant access की जानकारी लें।'
        : 'Ask your Admin about assistant access.') +
    '\n\n' +
    (hindi ? 'बताइए, कौन-सा काम करना है?' : 'What would you like to do?')
  );
}
