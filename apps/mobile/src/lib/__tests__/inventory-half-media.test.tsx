import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InventoryHalfMedia } from '@/components/inventory-half-media';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { LedgerItem } from '@brokeriq/shared';

const { act, create } = require('react-test-renderer');
jest.mock('@/lib/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api', () => ({
  api: jest.fn(),
  API_URL: 'https://brokeriq.example/api',
  authStore: { get: () => ({ accessToken: 'test-session' }) },
  captureAccountContext: () => ({ userId: 'admin', scope: 'workspace' }),
  assertAccountContext: jest.fn(),
  ApiError: class extends Error {
    constructor(mockStatus: number, mockBody: any) {
      super(mockBody.message);
      Object.assign(this, { status: mockStatus, body: mockBody });
    }
  },
}));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { primary: '#4F46E5', muted: '#475569' } }) }));
jest.mock('expo-image', () => ({ Image: 'TestImage' }));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ status: 'idle', addListener: () => ({ remove: jest.fn() }), pause: jest.fn() }),
  VideoView: 'TestVideo',
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('lucide-react-native', () => ({ Check: () => null, Square: () => null }));
jest.mock('@/ui', () => ({
  Button: 'TestButton',
  ErrorView: 'TestError',
  Txt: require('react-native').Text,
  Sheet: ({ open, children, footer }: any) =>
    open ? (
      <>
        {children}
        {footer}
      </>
    ) : null,
}));

describe('Admin Half-access media review', () => {
  let tree: any;
  let client: QueryClient;
  const item = { id: 'property' } as LedgerItem;
  const photo = {
    url: 'https://media.example/property-photo.webp',
    kind: 'PHOTO',
    approved: false,
    previewUrl: 'https://brokeriq.example/api/inventory/property/half-media/preview/review-snapshot',
    reviewToken: 'review-snapshot',
  };
  let options: { revision: number; privacyRevision: number; media: (typeof photo)[] };
  const posts = () => (api as jest.Mock).mock.calls.filter((call) => call[1]?.method === 'POST');
  const buttons = () => tree.root.findAllByType('TestButton');
  const button = (title: string) => buttons().find((node: any) => node.props.title === title);
  const checkbox = (label: string) =>
    tree.root.findAll((node: any) => node.props.accessibilityRole === 'checkbox' && node.props.accessibilityLabel.startsWith(label))[0];
  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  async function mount() {
    await act(async () => {
      tree = create(
        <QueryClientProvider client={client}>
          <InventoryHalfMedia item={item} />
        </QueryClientProvider>,
      );
    });
    await flush();
  }
  async function open() {
    await mount();
    await act(async () => button('Review Half-access media').props.onPress());
    await flush();
  }
  async function selectPhoto() {
    act(() => button('Preview photo 1').props.onPress());
    act(() => tree.root.findByType('TestImage').props.onLoad());
    act(() => checkbox('Select photo 1').props.onPress());
  }
  function confirm() {
    act(() => checkbox('I reviewed every selected photo').props.onPress());
  }
  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
    options = { revision: 7, privacyRevision: 3, media: [photo] };
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'firm-a' } } });
    (api as jest.Mock).mockImplementation((_path: string, init?: any) =>
      Promise.resolve(init?.method === 'POST' ? { approvedCount: init.body.media.length } : options),
    );
  });
  afterEach(() => {
    act(() => tree?.unmount());
    client.clear();
  });

  it('starts with no chosen items and requires preview, selection and explicit privacy confirmation', async () => {
    await open();
    expect(button('Approve 0 selected').props.disabled).toBe(true);
    expect(checkbox('Select photo 1').props.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
    await selectPhoto();
    expect(button('Approve 1 selected').props.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
    confirm();
    expect(button('Approve 1 selected').props.disabled).toBe(false);
    await act(async () => button('Approve 1 selected').props.onPress());
    await flush();
    expect(posts()[0][1].body).toEqual({
      expectedRevision: 7,
      privacyReviewed: true,
      media: [{ url: photo.url, kind: 'PHOTO', reviewToken: photo.reviewToken }],
    });
  });

  it.each(['SUB_BROKER_ADMIN', 'BROKER_AGENT', 'USER'])('does not fetch or show approval for %s', async (role) => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'other', role, delegatedPermissions: ['inventory:view', 'inventory:approve_details'] } });
    await mount();
    expect(buttons()).toHaveLength(0);
    expect(api).not.toHaveBeenCalled();
  });

  it('respects Admin module permissions', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN', rolePermissions: ['inventory:view'] } });
    await mount();
    expect(buttons()).toHaveLength(0);
    expect(api).not.toHaveBeenCalled();
  });

  it('replaces approval only through the explicit revoke-all confirmation', async () => {
    options = { ...options, media: [{ ...photo, approved: true }] };
    await open();
    expect(button('Approve 0 selected').props.disabled).toBe(true);
    act(() => button('Revoke all Half-access media').props.onPress());
    expect(posts()).toHaveLength(0);
    expect(button('Confirm revoke all media').props.disabled).toBe(true);
    act(() => checkbox('I confirm that all photos/videos').props.onPress());
    await act(async () => button('Confirm revoke all media').props.onPress());
    await flush();
    expect(posts()[0][1].body).toEqual({ expectedRevision: 7, privacyReviewed: true, media: [] });
  });

  it('clears stale selections and blocks saving when the conflict refresh fails', async () => {
    await open();
    await selectPhoto();
    confirm();
    (api as jest.Mock).mockImplementation((_path: string, init?: any) =>
      Promise.reject(
        init?.method === 'POST' ? new ApiError(409, { statusCode: 409, code: 'CONFLICT', message: 'Property changed' }) : new Error('Refresh unavailable'),
      ),
    );
    await act(async () => button('Approve 1 selected').props.onPress());
    await flush();
    expect(posts()).toHaveLength(1);
    expect(button('Approve 0 selected').props.disabled).toBe(true);
    expect(tree.root.findAllByType('TestImage')).toHaveLength(0);
    expect(tree.root.findAllByType('TestError').length).toBeGreaterThan(0);
  });

  it('uses the fresh revision and requires another preview after a conflict', async () => {
    await open();
    await selectPhoto();
    confirm();
    options = { ...options, revision: 8 };
    (api as jest.Mock).mockImplementation((_path: string, init?: any) =>
      init?.method === 'POST'
        ? Promise.reject(new ApiError(409, { statusCode: 409, code: 'CONFLICT', message: 'Property changed' }))
        : Promise.resolve(options),
    );
    await act(async () => button('Approve 1 selected').props.onPress());
    await flush();
    expect(button('Approve 0 selected').props.disabled).toBe(true);
    expect(checkbox('Select photo 1').props.disabled).toBe(true);
    await selectPhoto();
    confirm();
    (api as jest.Mock).mockImplementation((_path: string, init?: any) => Promise.resolve(init?.method === 'POST' ? { approvedCount: 1 } : options));
    await act(async () => button('Approve 1 selected').props.onPress());
    await flush();
    expect(posts()[1][1].body.expectedRevision).toBe(8);
  });

  it('clears the open review when the workspace changes', async () => {
    await open();
    await selectPhoto();
    confirm();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'admin', role: 'BROKER_ADMIN', organization: { id: 'firm-b' } } });
    await act(async () =>
      tree.update(
        <QueryClientProvider client={client}>
          <InventoryHalfMedia item={item} />
        </QueryClientProvider>,
      ),
    );
    await flush();
    expect(button('Approve 1 selected')).toBeUndefined();
    expect(posts()).toHaveLength(0);
    expect(client.getQueryCache().findAll({ queryKey: ['inventory-half-media', 'property', 'admin', 'firm-b'] })).toHaveLength(1);
  });

  it('guards dismissal while the save is pending', async () => {
    await open();
    await selectPhoto();
    confirm();
    let finish: (value: unknown) => void = () => undefined;
    (api as jest.Mock).mockImplementation((_path: string, init?: any) =>
      init?.method === 'POST'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve(options),
    );
    await act(async () => button('Approve 1 selected').props.onPress());
    await flush();
    expect(button('Cancel').props.disabled).toBe(true);
    const sheet = tree.root.find((node: any) => node.props.title === 'Review Half-access media' && typeof node.props.onClose === 'function');
    act(() => sheet.props.onClose());
    expect(button('Approve 1 selected')).toBeDefined();
    await act(async () => finish({ approvedCount: 1 }));
    await flush();
    expect(button('Approve 1 selected')).toBeUndefined();
  });
  it('prepares privacy snapshots only after the Admin opens review', async () => {
    await mount();
    expect(api).not.toHaveBeenCalled();
    await act(async () => button('Review Half-access media').props.onPress());
    await flush();
    expect(api).toHaveBeenCalledWith('/inventory/property/half-media', expect.any(Object));
  });

  it.each([
    { previewUrl: null, reviewToken: null },
    { previewUrl: 'https://other.example/api/inventory/property/half-media/preview/review-snapshot', reviewToken: 'review-snapshot' },
    { previewUrl: 'https://brokeriq.example/api/inventory/other-property/half-media/preview/review-snapshot', reviewToken: 'review-snapshot' },
  ])('never falls back to original media when the privacy snapshot is missing or untrusted', async (override) => {
    options = { ...options, media: [{ ...photo, ...override }] } as any;
    await open();
    expect(button('Preview photo 1')).toBeUndefined();
    expect(tree.root.findAllByType('TestImage')).toHaveLength(0);
    expect(checkbox('Select photo 1').props.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
    expect(button('Refresh media')).toBeDefined();
  });
});
