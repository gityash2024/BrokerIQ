import React from 'react';
import { KycMedia } from '../kyc-media';
const { act, create } = require('react-test-renderer');
const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({ api: (...args: any[]) => mockApi(...args), API_URL: 'https://api.example/api' }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'reviewer', role: 'BROKER_ADMIN', organization: { id: 'firm' } } }) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { danger: '#b91c1c' } }) }));
jest.mock('lucide-react-native', () => ({ RefreshCw: () => null }));
jest.mock('expo-image', () => ({ Image: (p: any) => require('react').createElement('PreviewImage', p) }));
jest.mock('@/components/request-loader', () => ({ InlineLoader: () => null, LoadingArtwork: () => null }));
jest.mock('@/ui', () => ({
  Txt: require('react-native').Text,
  Row: require('react-native').View,
  Button: (p: any) => require('react').createElement('RetryButton', p),
}));
const uri = 'https://api.example/api/media/kyc/document';
afterEach(() => mockApi.mockReset());
it('keeps thumbnail failure accessible and retries into the same private preview', async () => {
  mockApi.mockRejectedValueOnce(new Error('Not Found')).mockResolvedValueOnce({ data: 'cHJldmlldw==', contentType: 'image/png', pages: 1, page: 1 });
  let tree: any;
  try {
    await act(async () => {
      tree = create(<KycMedia thumbnail uri={uri} style={{ width: 50, height: 50 }} />);
    });
    const retry = tree.root.findAll((node: any) => node.props.accessibilityLabel === 'Retry KYC document preview' && node.props.onPress)[0];
    expect(retry).toBeDefined();
    expect(retry.props.accessibilityLabel).toBe('Retry KYC document preview');
    expect(retry.props.accessibilityHint).toBe('Not Found');
    expect(tree.root.findAllByType('RetryButton')).toHaveLength(0);
    await act(async () => {
      retry.props.onPress();
    });
    expect(mockApi).toHaveBeenCalledTimes(2);
    expect(mockApi.mock.calls[1][0]).toBe('/media/kyc/document?render=page&page=1');
    expect(tree.root.findByType('PreviewImage').props.source.uri).toBe('data:image/png;base64,cHJldmlldw==');
  } finally {
    act(() => tree?.unmount());
  }
});
it('retains the explanatory error and Retry action for a full-size viewer', async () => {
  mockApi.mockRejectedValue(new Error('Preview unavailable'));
  let tree: any;
  try {
    await act(async () => {
      tree = create(<KycMedia uri={uri} style={{ width: '100%', height: 300 }} />);
    });
    expect(JSON.stringify(tree.toJSON())).toContain('Preview unavailable');
    expect(tree.root.findByType('RetryButton').props.title).toBe('Retry');
  } finally {
    act(() => tree?.unmount());
  }
});
