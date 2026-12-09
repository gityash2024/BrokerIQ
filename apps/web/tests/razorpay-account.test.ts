// SDK/HTTP races run in isolation; these assertions do not claim provider or browser acceptance.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { payWithRazorpay } from '../src/lib/razorpay';
import { AccountScopeChangedError, authStore } from '../src/lib/api';

class Storage {
  values = new Map<string, string>();
  getItem(k: string) {
    return this.values.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.values.set(k, v);
  }
  removeItem(k: string) {
    this.values.delete(k);
  }
}
const windowStub = new EventTarget() as EventTarget & { Razorpay?: any };
Object.defineProperty(globalThis, 'window', { value: windowStub, configurable: true });
Object.defineProperty(globalThis, 'document', { value: { cookie: '' }, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: new Storage(), configurable: true });
const order = { keyId: 'isolated-key', orderId: 'isolated-order', amount: 100, currency: 'INR', name: 'BrokerIQ', description: 'Isolated test' };
const signed = { razorpay_order_id: order.orderId, razorpay_payment_id: 'isolated-payment', razorpay_signature: 'isolated-signature' };
const login = (org = 'isolated-a') =>
  authStore.set({
    accessToken: 'isolated-token',
    refreshToken: 'isolated-refresh',
    user: { id: 'isolated-user', role: 'BROKER_ADMIN', organization: { id: org } },
  } as any);
let sdk: any;
beforeEach(() => {
  windowStub.Razorpay = class {
    options: any;
    constructor(options: any) {
      this.options = options;
      sdk = this;
    }
    open() {}
    close() {
      this.options.modal.ondismiss();
    }
    on() {}
  };
  login();
});
afterEach(() => {
  mock.restoreAll();
});
const tick = () => new Promise((resolve) => setImmediate(resolve));
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200 });

test('duplicate SDK callbacks verify once and dismiss cannot race a successful server confirmation', async () => {
  let release!: (r: Response) => void;
  const fetch = mock.method(
    globalThis,
    'fetch',
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  const result = payWithRazorpay(order);
  await tick();
  const first = sdk.options.handler(signed);
  const second = sdk.options.handler(signed);
  sdk.options.modal.ondismiss();
  await tick();
  assert.equal(fetch.mock.callCount(), 1);
  release(ok());
  await Promise.all([first, second]);
  assert.equal(await result, true);
});

test('switching accounts before an SDK callback sends no verification using the next account', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => ok());
  const result = payWithRazorpay(order);
  const rejected = assert.rejects(result, AccountScopeChangedError);
  await tick();
  const callback = sdk.options.handler;
  login('isolated-b');
  await callback(signed);
  await rejected;
  assert.equal(fetch.mock.callCount(), 0);
});

test('same-account A to B to A switch fences a verification already in flight', async () => {
  let release!: (r: Response) => void;
  const fetch = mock.method(
    globalThis,
    'fetch',
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  const result = payWithRazorpay(order);
  const rejected = assert.rejects(result, AccountScopeChangedError);
  await tick();
  const callback = sdk.options.handler(signed);
  await tick();
  login('isolated-b');
  login();
  release(ok());
  await callback;
  await rejected;
  assert.equal(fetch.mock.callCount(), 1);
});

test('a callback for another order is rejected before any request', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => ok());
  const result = payWithRazorpay(order);
  const rejected = assert.rejects(result, /Payment verification failed/);
  await tick();
  await sdk.options.handler({ ...signed, razorpay_order_id: 'another-order' });
  await rejected;
  assert.equal(fetch.mock.callCount(), 0);
});

test('a normal user dismissal is not a payment confirmation', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => ok());
  const result = payWithRazorpay(order);
  await tick();
  sdk.options.modal.ondismiss();
  assert.equal(await result, false);
  assert.equal(fetch.mock.callCount(), 0);
});
