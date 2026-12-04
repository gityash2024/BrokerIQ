import { useNativeForm } from '@/lib/native-form';
import { useEffect, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { normalizePropertyDate, propertyDateSchema, displayCalendarDate, parseCalendarInput } from '@brokeriq/shared';
import { fonts, useTheme } from '@/lib/theme';
import { CalendarDays, X } from 'lucide-react-native';
import { Button, Txt } from '@/ui';

/** Calendar dates stay date-only: no UTC conversion can move the selected day. */
export function PropertyDateField({
  label,
  value,
  onChange,
  compact = false,
}: {
  label: string;
  value?: string | null;
  onChange: (date: string | null) => void;
  compact?: boolean;
}) {
  const { c } = useTheme();
  const nativeForm = useNativeForm();
  const [manual, setManual] = useState(displayCalendarDate(String(normalizePropertyDate(value) || '')));
  useEffect(() => setManual(displayCalendarDate(String(normalizePropertyDate(value) || ''))), [value]);
  const [open, setOpen] = useState(false);
  const parsed = propertyDateSchema.safeParse(value);
  const selected = parsed.success ? new Date(`${parsed.data}T12:00:00`) : new Date();
  const change = (date: Date) => onChange(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`);
  const show = () => {
    if (Platform.OS === 'android')
      DateTimePickerAndroid.open({
        value: selected,
        mode: 'date',
        onChange: (event, date) => {
          if (event.type === 'set' && date) change(date);
        },
      });
    else setOpen(true);
  };
  return (
    <View style={{ gap: 4 }}>
      <Txt v="small">{label}</Txt>
      <View style={{ flexDirection: compact ? 'row' : 'column', gap: 4 }}>
        <TextInput
          accessibilityLabel={`Enter ${label} manually`}
          value={manual}
          placeholder="DD/MM/YYYY"
          placeholderTextColor={c.muted}
          style={{
            flex: compact ? 1 : undefined,
            minWidth: 0,
            minHeight: 44,
            borderWidth: nativeForm ? 0 : 1,
            borderBottomWidth: nativeForm ? 1 : undefined,
            borderColor: c.line,
            borderRadius: nativeForm ? 0 : 9,
            paddingHorizontal: 10,
            paddingVertical: 8,
            color: c.fg,
            fontFamily: fonts.body,
            fontSize: 14,
          }}
          onChangeText={(next) => {
            setManual(next);
            const iso = parseCalendarInput(next);
            if (iso != null) onChange(iso || null);
          }}
        />
        <Button
          title={compact ? undefined : value ? displayCalendarDate(String(normalizePropertyDate(value))) : 'Select date'}
          accessibilityLabel={label}
          icon={compact ? <CalendarDays size={20} color={c.brand} /> : undefined}
          style={compact ? { width: 44, minWidth: 44, paddingHorizontal: 0 } : undefined}
          variant="secondary"
          onPress={show}
        />
        {!!value && (
          <Button
            title={compact ? undefined : `Clear ${label}`}
            accessibilityLabel={`Clear ${label}`}
            icon={compact ? <X size={18} color={c.muted} /> : undefined}
            style={compact ? { width: 44, minWidth: 44, paddingHorizontal: 0 } : undefined}
            size="sm"
            variant="ghost"
            onPress={() => onChange(null)}
          />
        )}
      </View>
      {open && (
        <>
          <DateTimePicker value={selected} mode="date" onChange={(_, date) => date && change(date)} />
          <Button title="Done" size="sm" onPress={() => setOpen(false)} />
        </>
      )}
    </View>
  );
}
