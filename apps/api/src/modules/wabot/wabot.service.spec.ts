import { WaBotService } from './wabot.service';
function setup() {
  const prisma = {
    whatsAppSubscriber: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn(), update: jest.fn() },
    savedSearch: { updateMany: jest.fn() },
    conversation: { findFirst: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction(fn: (tx: any) => Promise<unknown>) {
      return fn(this);
    },
    message: { count: jest.fn().mockResolvedValue(0) },
    locality: { findFirst: jest.fn().mockResolvedValue({ slug: 'sector-54', name: 'Sector 54' }) },
  };
  const listings = { search: jest.fn().mockResolvedValue({ total: 0, items: [] }) };
  const wa = { send: jest.fn().mockResolvedValue({}) };
  const service = new WaBotService(
    { enabled: async () => true } as any,
    prisma as any,
    {} as any,
    {} as any,
    listings as any,
    wa as any,
    { isEnabled: async () => true } as any,
  );
  return { service, prisma, wa, listings };
}
it('help and unrecognised messages work without any AI model or paid provider', async () => {
  const { service, wa } = setup();
  expect(await service.handle('+919999000001', 'help', 'Broker')).toContain('BrokerIQ');
  expect(await service.handle('+919999000001', 'Thanks, see you later', null)).toBeNull();
  expect(wa.send).not.toHaveBeenCalled();
});
it('STOP retains opt-out instead of continuing automatic outreach', async () => {
  const { service, prisma } = setup();
  prisma.whatsAppSubscriber.findUnique.mockResolvedValue({ id: 'subscriber', active: true });
  expect(await service.handle('+919999000001', 'stop', null)).toContain('नहीं आएँगे');
  expect(prisma.whatsAppSubscriber.update).toHaveBeenCalledWith({ where: { id: 'subscriber' }, data: { active: false } });
});
it('stays silent in an active broker conversation', async () => {
  const { service, prisma, wa } = setup();
  prisma.conversation.findFirst.mockResolvedValue({ id: 'conversation', contactPhone: '+919999000001', messages: [{ body: 'help' }] });
  prisma.message.count.mockResolvedValue(1);
  expect(await service.onPlatformMessage('conversation')).toBeNull();
  expect(wa.send).not.toHaveBeenCalled();
});
