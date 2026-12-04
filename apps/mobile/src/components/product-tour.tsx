import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { usePathname } from 'expo-router';
import { Compass } from 'lucide-react-native';
import * as SecureStore from 'expo-secure-store';
import { productGuidance } from '@brokeriq/shared';
import { useSession } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { Button, IconBtn, Sheet, Txt } from '@/ui';

/** Native, skippable contextual tour: it never navigates, types, or submits for the user. */
export function NativeProductTour({ menu = false, onStart, iconColor }: { menu?: boolean; onStart?: () => void; iconColor?: string }) {
  const path = usePathname();
  const user = useSession((state) => state.session?.user);
  const { c } = useTheme();
  const guide = productGuidance(path);
  const [open, setOpen] = useState(false),
    [step, setStep] = useState(0),
    [seen, setSeen] = useState(true);
  const key = `biq-tour-v1-${user?.id ?? 'guest'}-${user?.role ?? 'public'}-${guide.key}`.replace(/[^\w.-]/g, '_');
  useEffect(() => {
    let active = true;
    setOpen(false);
    setStep(0);
    void SecureStore.getItemAsync(key)
      .then((value) => {
        if (active) setSeen(!!value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [key, path]);
  function close() {
    setOpen(false);
    setSeen(true);
    void SecureStore.setItemAsync(key, 'seen').catch(() => undefined);
  }
  function start() {
    onStart?.();
    setStep(0);
    setOpen(true);
  }
  return (
    <>
      {menu ? (
        <Button title="Product tour" variant="secondary" onPress={start} />
      ) : (
        <IconBtn accessibilityLabel="Product tour" onPress={start} style={{ backgroundColor: 'transparent' }}>
          <Compass size={19} color={iconColor ?? c.brand} />
        </IconBtn>
      )}
      <Sheet
        open={open}
        onClose={close}
        title={guide.title}
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Skip tour" variant="ghost" onPress={close} />
            <Button
              title={step === guide.steps.length - 1 ? 'Done' : 'Next'}
              onPress={() => (step === guide.steps.length - 1 ? close() : setStep((s) => s + 1))}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <View style={{ gap: 16, paddingVertical: 12 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {guide.steps.map((_, i) => (
              <View key={i} style={{ height: 4, flex: 1, borderRadius: 4, backgroundColor: i <= step ? c.brand : c.line }} />
            ))}
          </View>
          <Txt v="caption" color="muted" accessibilityLiveRegion="polite">
            Step {step + 1} of {guide.steps.length}
          </Txt>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: c.surface2, justifyContent: 'center', alignItems: 'center' }}>
            <Compass size={25} color={c.brand} />
          </View>
          <Txt v="h2">{guide.steps[step].title}</Txt>
          <Txt>{guide.steps[step].description}</Txt>
          {step > 0 && <Button title="Back" variant="secondary" onPress={() => setStep((s) => s - 1)} />}
          {!seen && (
            <Txt v="caption" color="muted">
              Replay this guide anytime from Product tour.
            </Txt>
          )}
        </View>
      </Sheet>
    </>
  );
}
