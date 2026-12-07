/** Historical reminder bodies can contain property addresses or private video URLs. */
export const VISIT_REMINDER_BODY = 'Open the visit for property details';

/** Present safely without rewriting the durable notification history. */
export function presentNotification<T extends { kind: string; body: string | null }>(note: T): T {
  return note.kind === 'VISIT_REMINDER' ? { ...note, body: VISIT_REMINDER_BODY } : note;
}
