import { useNativeForm } from '@/lib/native-form';
import { useCompactFilters } from '@/lib/filter-density';
import { useState } from 'react';
import { View, Pressable } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { Txt, Sheet } from '@/ui';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
export function ChoiceField({
  access = true,
  label,
  value,
  choices,
  onChange,
  emptyLabel = 'Not recorded',
  labels,
  paired = false,
}: {
  access?: boolean;
  label: string;
  value?: string | null;
  choices: string[];
  onChange: (v: string | null) => void;
  emptyLabel?: string;
  labels?: Record<string, string>;
  paired?: boolean;
}) {
  const { c } = useTheme();
  const nativeForm = useNativeForm();
  const compactFilter = useCompactFilters();
  const nativeSurface = nativeForm && !compactFilter;
  const nativeRow = nativeSurface && !paired;
  const [open, setOpen] = useState(false);
  const display = (option: string | null) => (option ? (labels?.[option] ?? option.replace(/_/g, ' ')) : emptyLabel);
  return (
    <View style={{ gap: 4, flex: paired ? 1 : undefined }}>
      {!nativeRow && (
        <Txt v="caption" color="muted">
          {label}
        </Txt>
      )}
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityValue={{ text: display(value ?? null) }}
        accessibilityState={{ expanded: open }}
        onPress={() => (access ? setOpen(true) : toast.info('Ask your Broker Admin for permission to use this action.'))}
        style={{
          minHeight: nativeRow ? 48 : 44,
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: nativeSurface ? 0 : 1,
          borderBottomWidth: nativeSurface ? 1 : undefined,
          borderColor: c.line,
          borderRadius: nativeSurface ? 0 : 10,
          paddingHorizontal: nativeRow ? 0 : 10,
          backgroundColor: nativeSurface ? 'transparent' : c.surface,
        }}
      >
        {nativeRow && (
          <Txt v="small" color="muted" style={{ flex: 1, minWidth: 0, paddingRight: 12, fontSize: 13 }}>
            {label}
          </Txt>
        )}
        <Txt
          numberOfLines={nativeRow ? 2 : 1}
          style={{
            flex: nativeRow ? undefined : 1,
            maxWidth: nativeRow ? '54%' : undefined,
            minWidth: 0,
            fontSize: 14,
            textAlign: nativeRow ? 'right' : 'left',
            marginRight: nativeRow ? 8 : 0,
          }}
          color={value ? 'fg' : 'muted'}
        >
          {display(value ?? null)}
        </Txt>
        <ChevronDown size={16} color={c.muted} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {[null, ...choices].map((option) => (
          <Pressable
            key={option ?? 'unknown'}
            onPress={() => {
              onChange(option);
              setOpen(false);
            }}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 10,
              minHeight: nativeRow ? 48 : 44,
              flexDirection: 'row',
              justifyContent: 'space-between',
              borderBottomWidth: 1,
              borderBottomColor: c.line,
            }}
          >
            <Txt>{display(option)}</Txt>
            {value === option && <Check size={19} color={c.brand} />}
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}
