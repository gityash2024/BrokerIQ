import React from 'react';
import { RazorpayCheckout, type RzpOrder } from '@/components/razorpay';
import { WebView } from 'react-native-webview';
const { act, create } = require('react-test-renderer');
let mockEpoch = 1;
const mockVerify = jest.fn();
const mockError = jest.fn();
jest.mock('@/lib/api', () => {
  class AccountScopeChangedError extends Error {}
  return {
    AccountScopeChangedError,
    captureAccountContext: () => ({ epoch: mockEpoch }),
    assertAccountContext: (owner: { epoch: number }) => {
      if (owner.epoch !== mockEpoch) throw new AccountScopeChangedError();
    },
    api: (...args: unknown[]) => mockVerify(...args),
  };
});
jest.mock('@/lib/hooks', () => ({ showError: (...args: unknown[]) => mockError(...args) }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { bg: '#fff' } }) }));
jest.mock('lucide-react-native', () => ({ X: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('react-native-webview', () => ({ WebView: require('react-native').View }));
jest.mock('@/ui', () => ({ IconBtn: require('react-native').Pressable, Txt: require('react-native').Text }));

const order: RzpOrder = { keyId: 'isolated-key', orderId: 'isolated-order', amount: 100, currency: 'INR', name: 'BrokerIQ', description: 'Isolated test' };
const signed = { razorpay_order_id: order.orderId, razorpay_payment_id: 'isolated-payment', razorpay_signature: 'isolated-signature' };
describe('native payment SDK callbacks', () => {
  let tree: any;
  const paid = jest.fn(),
    close = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    mockEpoch = 1;
    mockVerify.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    act(() => tree?.unmount());
  });
  const render = (value = order) => {
    act(() => {
      tree = create(<RazorpayCheckout order={value} onPaid={paid} onClose={close} />);
    });
    return tree.root.findAllByType(WebView).find((node: any) => node.props.onMessage);
  };
  const message = (node: any, body: unknown) => node.props.onMessage({ nativeEvent: { data: JSON.stringify(body) } });
  it('confirms only after the server and ignores duplicate SDK messages', async () => {
    let release!: (value: unknown) => void;
    mockVerify.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const web = render();
    let first: Promise<void>;
    await act(async () => {
      first = message(web, { ok: true, r: signed });
    });
    expect(paid).not.toHaveBeenCalled();
    await act(async () => {
      await message(web, { ok: true, r: signed });
    });
    expect(mockVerify).toHaveBeenCalledTimes(1);
    await act(async () => {
      release({ ok: true });
      await first!;
    });
    expect(paid).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(mockVerify.mock.calls[0][1].ownerContext.epoch).toBe(1);
  });
  it('does not verify or close a later account after a scope change', async () => {
    const web = render();
    mockEpoch++;
    await act(async () => {
      await message(web, { ok: true, r: signed });
    });
    expect(mockVerify).not.toHaveBeenCalled();
    expect(paid).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(mockError).not.toHaveBeenCalled();
  });
  it('ignores a server response after an A to B to A switch', async () => {
    let release!: (value: unknown) => void;
    mockVerify.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const web = render();
    let pending: Promise<void>;
    await act(async () => {
      pending = message(web, { ok: true, r: signed });
    });
    mockEpoch += 2;
    await act(async () => {
      release({ ok: true });
      await pending!;
    });
    expect(paid).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
  it('rejects a message bound to another order without a network request', async () => {
    const web = render();
    await act(async () => {
      await message(web, { ok: true, r: { ...signed, razorpay_order_id: 'other-order' } });
    });
    expect(mockVerify).not.toHaveBeenCalled();
    expect(paid).not.toHaveBeenCalled();
    expect(mockError).toHaveBeenCalled();
  });
  it('escapes text embedded in the checkout script without dropping the original value', () => {
    const web = render({ ...order, name: '</script><script>untrusted</script>' });
    expect(web.props.source.html).not.toContain('name":"</script>');
    expect(web.props.source.html).toContain('\\u003c/script>');
  });
});
