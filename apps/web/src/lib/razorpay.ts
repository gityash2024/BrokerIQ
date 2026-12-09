'use client';
import { api, assertAccountContext, captureAccountContext } from './api';

declare global {
  interface Window {
    Razorpay?: any;
  }
}

function load(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => res();
    s.onerror = () => rej(new Error('Razorpay load नहीं हुआ'));
    document.body.appendChild(s);
  });
}

/** Opens a server-created order; SDK callbacks cannot cross an account/workspace boundary. */
export async function payWithRazorpay(order: {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: any;
}): Promise<boolean> {
  const owner = captureAccountContext();
  await load();
  assertAccountContext(owner);
  return new Promise((resolve, reject) => {
    let settled = false;
    let verifying = false;
    let rzp: any;
    const cleanup = () => {
      window.removeEventListener('biq-auth', changed);
      window.removeEventListener('storage', changed);
    };
    const fail = (error: unknown) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(error);
      }
    };
    const finish = (value: boolean) => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(value);
      }
    };
    const changed = () => {
      try {
        assertAccountContext(owner);
      } catch (error) {
        fail(error);
        rzp?.close?.();
      }
    };
    rzp = new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill,
      theme: { color: '#4f46e5' },
      handler: async (r: any) => {
        if (settled || verifying) return;
        verifying = true;
        try {
          assertAccountContext(owner);
          if (r?.razorpay_order_id !== order.orderId || typeof r?.razorpay_payment_id !== 'string' || typeof r?.razorpay_signature !== 'string')
            throw new Error('Payment verification failed. Refresh billing and try again.');
          await api('/billing/verify', { method: 'POST', body: r, ownerContext: owner });
          assertAccountContext(owner);
          finish(true);
        } catch (error) {
          fail(error);
        }
      },
      modal: {
        ondismiss: () => {
          if (!verifying) finish(false);
        },
      },
    });
    rzp.on?.('payment.failed', (event: any) => fail(new Error(event?.error?.description || 'Payment verification failed. Refresh billing and try again.')));
    window.addEventListener('biq-auth', changed);
    window.addEventListener('storage', changed);
    try {
      assertAccountContext(owner);
      rzp.open();
    } catch (error) {
      fail(error);
    }
  });
}
