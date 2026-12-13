import React from 'react';
import { InboxPropertyShare } from '@/components/inbox-property-share';
import { VisitPropertyPicker } from '@/components/visit-property-picker';
import { api } from '@/lib/api';
const { act, create } = require('react-test-renderer');
const mockApi = api as jest.Mock;
const mockToast = { error: jest.fn(), success: jest.fn() };
let mockUser: any = { id: 'broker', role: 'BROKER_ADMIN' };
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { line: '#ddd', primary: '#7135eb' } }) }));
jest.mock('lucide-react-native', () => ({ ChevronDown: () => null }));
jest.mock('@/components/keyboard-scroll-view', () => ({ ScrollView: require('react-native').ScrollView }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  captureAccountContext: () => ({ userId: 'broker', scope: 'firm' }),
  assertAccountContext: jest.fn(),
  errorMessage: (error: Error) => error.message,
}));
jest.mock('@/lib/toast', () => ({ toast: { error: (...args: any[]) => mockToast.error(...args), success: (...args: any[]) => mockToast.success(...args) } }));
jest.mock('@/components/visit-property-picker', () => ({ VisitPropertyPicker: () => null }));
jest.mock('@/ui', () => {
  const { View, Text, Pressable } = require('react-native');
  return {
    Txt: Text,
    Chip: View,
    Sheet: ({ open, children }: any) => (open ? <View>{children}</View> : null),
    Button: ({ title, ...props }: any) => (
      <Pressable {...props}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
const items = [1, 2].map((n) => ({
  id: `item-${n}`,
  propertyCode: `BIQ-00000${n}`,
  sector: 'Sector 45',
  purpose: 'RENT',
  bhk: 2,
  monthlyRent: 30000,
  detailAccess: 'OWN',
  photoUrls: [`https://example.test/${n}.jpg`],
}));
let tree: any;
let serverItems: any[];
function server(path: string) {
  if (path.endsWith('/photo-gallery')) return Promise.resolve({ url: `https://brokeriq.example/photos/${(path.includes('item-1') ? 'a' : 'b').repeat(48)}` });
  const id = path.split('/').at(-1);
  return Promise.resolve(serverItems.find((item) => item.id === id) ?? { ...serverItems[0], id });
}
beforeEach(() => {
  serverItems = items.map((item) => ({ ...item, revision: 1 }));
  mockUser = { id: 'broker', role: 'BROKER_ADMIN' };
  mockApi.mockImplementation(server);
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.clearAllMocks();
});
const button = (prefix: string) => tree.root.findAll((node: any) => typeof node.props.title === 'string' && node.props.title.startsWith(prefix))[0];
it('previews multiple properties before sending, retains property galleries and sends only after confirmation', async () => {
  const onSend = jest.fn().mockResolvedValue(true),
    onDraft = jest.fn();
  mockApi.mockImplementation(server);
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  await act(async () => button('Preview').props.onPress());
  expect(onSend).not.toHaveBeenCalled();
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
  expect(onSend.mock.calls[0][0]).toContain('BIQ-000001');
  expect(onSend.mock.calls[1][0]).toContain('BIQ-000002');
  expect(onSend.mock.calls[0][0]).not.toContain('BIQ-000002');
  expect(onSend.mock.calls[0][0]).toContain('a'.repeat(48));
  expect(onSend.mock.calls[1][0]).toContain('b'.repeat(48));
  expect(onDraft).not.toHaveBeenCalled();
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
});
it('does not create a draft or send when any selected property loses permission', async () => {
  const onSend = jest.fn(),
    onDraft = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([{ ...items[0], detailAccess: 'RESTRICTED' }]));
  await act(async () => button('Preview').props.onPress());
  expect(onSend).not.toHaveBeenCalled();
  expect(onDraft).not.toHaveBeenCalled();
  expect(mockApi).not.toHaveBeenCalled();
  expect(mockToast.error).toHaveBeenCalled();
});

it('stops after the first failed property and never replays a partial batch', async () => {
  const onSend = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  mockApi.mockImplementation(server);
  act(() => {
    tree = create(<InboxPropertyShare onDraft={jest.fn()} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([...items, { ...items[0], id: 'item-3' }]));
  await act(async () => button('Preview').props.onPress());
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
});

it('uses the explicit photo-only option before preview without silently sharing videos', async () => {
  mockApi.mockImplementation(server);
  act(() => {
    tree = create(<InboxPropertyShare onDraft={jest.fn()} onSend={jest.fn()} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  act(() => button('Photos + videos').props.onPress());
  const option = tree.root.findAll((node: any) => node.props.label === 'All photos only' && node.props.onPress)[0];
  act(() => option.props.onPress());
  await act(async () => button('Preview').props.onPress());
  expect(mockApi.mock.calls.filter((call: any) => call[1]?.method === 'POST').every((call: any) => call[1].body.mediaMode === 'PHOTOS')).toBe(true);
});

it('fetches the current projection even for details-only preview and blocks a changed permission before sending', async () => {
  const onSend = jest.fn().mockResolvedValue(true),
    onDraft = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} draftPrefix="Existing client draft" />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([items[0]]));
  act(() => button('Photos + videos').props.onPress());
  const details = tree.root.findAll((node: any) => node.props.label === 'Details only' && node.props.onPress)[0];
  act(() => details.props.onPress());
  await act(async () => button('Preview').props.onPress());
  expect(mockApi).toHaveBeenCalledWith('/inventory/item-1', expect.objectContaining({ ownerContext: expect.any(Object) }));
  expect(mockApi.mock.calls.some((call: any) => call[1]?.method === 'POST')).toBe(false);
  serverItems[0] = { ...serverItems[0], detailAccess: 'APPROVED', detailAccessMode: 'HALF', photoUrls: [], revision: 2 };
  await act(async () => button('Send all').props.onPress());
  expect(onSend).not.toHaveBeenCalled();
  expect(onDraft).not.toHaveBeenCalled();
  expect(mockToast.error).toHaveBeenCalledWith('Property details or access changed. Review the refreshed preview before sharing.');
  expect(button('Preview')).toBeDefined();
});
it('does not append stale property text to an existing editable client draft after grant expiry', async () => {
  const onDraft = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} draftPrefix="Do not lose this client draft" />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([items[0]]));
  await act(async () => button('Preview').props.onPress());
  serverItems[0] = { ...serverItems[0], detailAccess: 'APPROVED', detailAccessMode: 'FULL', detailAccessExpiresAt: new Date(Date.now() - 1000).toISOString() };
  await act(async () => button('Add properties to editable draft').props.onPress());
  expect(onDraft).not.toHaveBeenCalled();
  expect(mockToast.error).toHaveBeenCalled();
});
it('preserves accepted messages and stops without replay when another grant is revoked during a batch', async () => {
  const onSend = jest.fn().mockImplementation(async () => {
    serverItems[1] = { ...serverItems[1], detailAccess: 'RESTRICTED', photoUrls: [] };
    return true;
  });
  act(() => {
    tree = create(<InboxPropertyShare onDraft={jest.fn()} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  await act(async () => button('Preview').props.onPress());
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(1);
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(button('Send all').props.disabled).toBe(true);
});
it('drops internal prepared media on a workspace switch without overwriting the external client draft', async () => {
  const onDraft = jest.fn(),
    onSend = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} draftPrefix="External draft" />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([items[0]]));
  await act(async () => button('Preview').props.onPress());
  mockUser = { ...mockUser, organization: { id: 'another-firm' } };
  act(() => tree.update(<InboxPropertyShare onDraft={onDraft} onSend={onSend} draftPrefix="External draft" />));
  expect(button('Send all')).toBeUndefined();
  expect(tree.root.findByType(VisitPropertyPicker).props.multiple.values).toEqual([]);
  expect(onDraft).not.toHaveBeenCalled();
  expect(onSend).not.toHaveBeenCalled();
});

it('describes only the selected photo/video mode in the preview while retaining other property facts', async () => {
  const video = 'https://brokeriq.example/api/media/f/listing/org/video.mp4';
  serverItems[0] = { ...serverItems[0], videoUrls: [video], amenities: ['LIFT'], details: { tenantTypes: ['FAMILY'] } };
  act(() => {
    tree = create(<InboxPropertyShare onDraft={jest.fn()} onSend={jest.fn()} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([serverItems[0]]));
  act(() => button('Photos + videos').props.onPress());
  act(() => tree.root.findAll((node: any) => node.props.label === 'All photos only' && node.props.onPress)[0].props.onPress());
  await act(async () => button('Preview').props.onPress());
  const text = tree.root
    .findAll((node: any) => typeof node.props.children === 'string')
    .map((node: any) => node.props.children)
    .join(' ');
  expect(text).toContain('Media: Photos');
  expect(text).not.toContain('Photos + video');
  expect(text).toContain('Lift: Yes');
  expect(text).not.toMatch(/Allowed tenants|Family/);
});

it.each([
  ['BOTH', 'All photos + videos'],
  ['PHOTOS', 'All photos only'],
  ['VIDEOS', 'All videos only'],
  ['DETAILS', 'Details only'],
])('keeps tenant suitability out of client drafts and sends for %s without removing media, lift or price', async (_mode, label) => {
  const onDraft = jest.fn(),
    onSend = jest.fn().mockResolvedValue(true);
  serverItems[0] = {
    ...serverItems[0],
    photoUrls: ['https://brokeriq.example/api/media/f/listing/org/202612/aaaaaaaaaaaaaaaaaaaa'],
    videoUrls: ['https://brokeriq.example/api/media/f/listing/org/202612/bbbbbbbbbbbbbbbbbbbb'],
    amenities: ['LIFT'],
    details: { tenantType: 'FAMILY', tenantTypes: ['FAMILY', 'BACHELORS'] },
  };
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} draftPrefix="Existing client draft" />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange([serverItems[0]]));
  act(() => button('Photos + videos').props.onPress());
  act(() => tree.root.findAll((node: any) => node.props.label === label && node.props.onPress)[0].props.onPress());
  await act(async () => button('Preview').props.onPress());
  await act(async () => button('Add properties to editable draft').props.onPress());
  expect(onDraft).toHaveBeenCalledTimes(1);
  const draft = onDraft.mock.calls[0][0];
  expect(draft).toContain('Existing client draft');
  expect(draft).toContain('Lift: Yes');
  expect(draft).toContain('30,000');
  expect(draft).not.toMatch(/Allowed tenants|Family|Bachelors/);
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onSend.mock.calls[0][0]).not.toMatch(/Allowed tenants|Family|Bachelors/);
  expect(serverItems[0].details).toEqual({ tenantType: 'FAMILY', tenantTypes: ['FAMILY', 'BACHELORS'] });
});

it('keeps all four formats available through the compact chooser without sending or changing selection', () => {
  const onSend = jest.fn(),
    onDraft = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  for (const [label, title] of [
    ['All videos only', 'Videos only'],
    ['Details only', 'Details only'],
    ['All photos only', 'Photos only'],
    ['All photos + videos', 'Photos + videos'],
  ]) {
    const chooser = tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Choose sharing format' && node.props.onPress)[0];
    act(() => chooser.props.onPress());
    const options = tree.root.findAll((node: any) => typeof node.props.label === 'string' && node.props.onPress);
    expect(new Set(options.map((node: any) => node.props.label)).size).toBe(4);
    act(() => options.find((node: any) => node.props.label === label).props.onPress());
    expect(button(title)).toBeDefined();
    expect(tree.root.findByType(VisitPropertyPicker).props.multiple.values).toEqual(items);
  }
  expect(mockApi).not.toHaveBeenCalled();
  expect(onSend).not.toHaveBeenCalled();
  expect(onDraft).not.toHaveBeenCalled();
});

it('requires explicit duplicate review before sending and preserves the reviewed preview while waiting', async () => {
  const onSend = jest.fn().mockResolvedValue(true),
    onDraft = jest.fn();
  mockApi.mockImplementation((path: string) => {
    if (!path.startsWith('/inventory/sharing-context')) return server(path);
    const ids = new URL('https://isolated.test' + path).searchParams.get('ids')!.split(',');
    return Promise.resolve({
      items: ids.map((id) => ({
        id,
        lastSharedAt: id === 'item-1' ? '2026-12-13T10:00:00Z' : null,
        lastSharedMessageId: id === 'item-1' ? 'old-message' : null,
        status: 'SENT',
        channel: 'WHATSAPP',
        match: { score: null, matched: 0, total: 0, reasons: [], differences: [], unknown: [] },
      })),
      hasRequirement: false,
      historyLimit: 1000,
      historyLimited: false,
    });
  });
  act(() => {
    tree = create(<InboxPropertyShare conversationId="client" onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  await act(async () => button('Preview').props.onPress());
  await act(async () => button('Send all').props.onPress());
  expect(onSend).not.toHaveBeenCalled();
  expect(onDraft).not.toHaveBeenCalled();
  expect(button('Send all').props.disabled).toBe(false);
  const acknowledgement = tree.root.findAll(
    (node: any) => node.props.label === 'I reviewed the history; share again if needed' && typeof node.props.onPress === 'function',
  )[0];
  expect(acknowledgement).toBeDefined();
  act(() => acknowledgement.props.onPress());
  await act(async () => button('Send all').props.onPress());
  expect(onSend).toHaveBeenCalledTimes(2);
});

it('clears another client’s selection and duplicate acknowledgement when switching the conversation', async () => {
  const onSend = jest.fn(),
    onDraft = jest.fn();
  act(() => {
    tree = create(<InboxPropertyShare conversationId="first-client" onDraft={onDraft} onSend={onSend} />);
  });
  act(() => tree.root.findByType(VisitPropertyPicker).props.multiple.onChange(items));
  act(() => tree.update(<InboxPropertyShare conversationId="second-client" onDraft={onDraft} onSend={onSend} />));
  expect(tree.root.findByType(VisitPropertyPicker).props.multiple.values).toHaveLength(0);
  expect(button('Send all')).toBeUndefined();
  expect(onSend).not.toHaveBeenCalled();
  expect(onDraft).not.toHaveBeenCalled();
});
