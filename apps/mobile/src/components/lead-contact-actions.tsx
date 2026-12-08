import { canUseBrokerChat } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { openLeadInbox } from '@/lib/inbox-composer';
import { Chip } from '@/ui';

/** Every channel opens the authorized internal composer and its durable lead trail. */
export function LeadContactActions({ lead, onOpen }: { lead: { id: string; phone?: string | null; email?: string | null }; onOpen?: () => void }) {
  const { user } = useAuth();
  if (!canUseBrokerChat(user)) return null;
  return (
    <>
      {!!lead.phone && (
        <Chip
          label="WhatsApp"
          onPress={() => {
            onOpen?.();
            openLeadInbox(lead.id);
          }}
        />
      )}
      {!!lead.phone && (
        <Chip
          label="SMS"
          onPress={() => {
            onOpen?.();
            openLeadInbox(lead.id, undefined, 'SMS');
          }}
        />
      )}
      {!!lead.email && (
        <Chip
          label="Email"
          onPress={() => {
            onOpen?.();
            openLeadInbox(lead.id, undefined, 'EMAIL');
          }}
        />
      )}
    </>
  );
}
