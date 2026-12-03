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
  const compact = useCompactFilters();
  const [open, setOpen] = useState(false);
  const display = (option: string | null) => (option ? (labels?.[option] ?? option.replace(/_/g, ' ')) : emptyLabel);
  return (
    <View style={{ gap: compact ? 4 : 6, flex: paired ? 1 : undefined }}>
      <Txt v="caption" color="muted">
        {label}
      </Txt>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityValue={{ text: display(value ?? null) }}
        accessibilityState={{ expanded: open }}
        onPress={() => (access ? setOpen(true) : toast.info('Ask your Broker Admin for permission to use this action.'))}
        style={{
          minHeight: 52,
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 10,
          paddingHorizontal: compact ? 10 : 14,
          backgroundColor: c.surface,
        }}
      >
        <Txt numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: compact ? 15 : 17 }} color={value ? 'fg' : 'muted'}>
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
            style={{ padding: 15, minHeight: 48, flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: c.line }}
          >
            <Txt>{display(option)}</Txt>
            {value === option && <Check size={19} color={c.brand} />}
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}
