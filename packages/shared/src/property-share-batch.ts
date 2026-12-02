/** Preserve whole property descriptions and URLs; never silently truncate a message. */
export function propertyShareMessages(descriptions: readonly string[], limit = 4096): string[] {
  const messages: string[] = [];
  for (const description of descriptions) {
    const text = description.trim();
    if (!text) continue;
    if (text.length > limit) throw new Error('One property description is too long. Shorten its details before sharing.');
    const last = messages.at(-1);
    if (last && last.length + 2 + text.length <= limit) messages[messages.length - 1] = last + '\n\n' + text;
    else messages.push(text);
  }
  return messages;
}

/** Stop at the first rejected/uncertain send. Never automatically replay a failed message. */
export async function sendPropertyBatch(messages: readonly string[], send: (text: string) => Promise<boolean>, onSent: (count: number) => void) {
  let sent = 0;
  for (const text of messages) {
    if (!(await send(text))) return { sent, complete: false };
    sent++;
    onSent(sent);
  }
  return { sent, complete: true };
}
