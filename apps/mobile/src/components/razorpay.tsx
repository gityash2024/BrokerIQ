import { useMemo, useRef } from 'react';
import { Modal, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { AccountScopeChangedError, api, assertAccountContext, captureAccountContext } from '@/lib/api';
import { showError } from '@/lib/hooks';
import { useTheme } from '@/lib/theme';
import { IconBtn, Txt } from '@/ui';

export interface RzpOrder {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: Record<string, string>;
}

/** Razorpay Standard Checkout inside a WebView; the signature is verified by the API. */
export function RazorpayCheckout({ order, onClose, onPaid }: { order: RzpOrder | null; onClose: () => void; onPaid: () => void }) {
  const { c } = useTheme();
  const orderId = order?.orderId;
  const owner = useMemo(() => (orderId ? captureAccountContext() : null), [orderId]);
  const activeOrder = useRef(order?.orderId);
  const handling = useRef(false);
  if (activeOrder.current !== order?.orderId) {
    activeOrder.current = order?.orderId;
    handling.current = false;
  }
  if (!order || !owner) return null;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><script src="https://checkout.razorpay.com/v1/checkout.js"></script></head>
<body style="background:#1e1b4b"><script>
var o=${JSON.stringify({ key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency, name: order.name, description: order.description, prefill: order.prefill ?? {}, theme: { color: '#4F46E5' } }).replace(/</g, '\\u003c')};
o.handler=function(r){window.ReactNativeWebView.postMessage(JSON.stringify({ok:true,r:r}))};
o.modal={ondismiss:function(){window.ReactNativeWebView.postMessage(JSON.stringify({ok:false}))}};
var rzp=new Razorpay(o);
rzp.on('payment.failed',function(e){window.ReactNativeWebView.postMessage(JSON.stringify({ok:false,error:e.error&&e.error.description}))});
rzp.open();
</script></body></html>`;
  const onMessage = async (raw: string) => {
    if (handling.current || activeOrder.current !== order.orderId) return;
    handling.current = true;
    try {
      assertAccountContext(owner);
      const d = JSON.parse(raw);
      if (!d.ok) {
        if (d.error) showError(new Error(String(d.error)));
        return;
      }
      if (d.r?.razorpay_order_id !== order.orderId || typeof d.r?.razorpay_payment_id !== 'string' || typeof d.r?.razorpay_signature !== 'string')
        throw new Error('Payment verification failed. Refresh billing and try again.');
      await api('/billing/verify', { method: 'POST', body: d.r, ownerContext: owner });
      assertAccountContext(owner);
      if (activeOrder.current === order.orderId) onPaid();
    } catch (error) {
      if (!(error instanceof AccountScopeChangedError)) showError(error);
    } finally {
      try {
        assertAccountContext(owner);
        if (activeOrder.current === order.orderId) onClose();
      } catch {
        /* A previous checkout cannot close the next account's modal. */
      }
    }
  };
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#1e1b4b' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 }}>
          <Txt v="bodyStrong" color="white">
            Secure payment · Razorpay
          </Txt>
          <IconBtn accessibilityLabel="Close" onPress={onClose}>
            <X size={22} color="#fff" />
          </IconBtn>
        </View>
        <WebView
          originWhitelist={['*']}
          source={{ html }}
          onMessage={(e) => onMessage(e.nativeEvent.data)}
          style={{ flex: 1, backgroundColor: c.bg }}
          javaScriptEnabled
        />
      </SafeAreaView>
    </Modal>
  );
}
