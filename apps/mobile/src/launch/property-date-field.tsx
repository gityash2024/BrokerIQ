import { useEffect, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { normalizePropertyDate, propertyDateSchema, displayCalendarDate, parseCalendarInput } from '@brokeriq/shared';
import { useTheme } from '@/lib/theme';
import { Button, Txt } from '@/ui';

/** Calendar dates stay date-only: no UTC conversion can move the selected day. */
export function PropertyDateField({ label, value, onChange }: { label: string; value?: string | null; onChange: (date: string | null) => void }) {
  const { c } = useTheme();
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
    <View style={{ gap: 6 }}>
      <Txt v="small">{label}</Txt>
      <TextInput
        accessibilityLabel={`Enter ${label} manually`}
        value={manual}
        placeholder="DD/MM/YYYY"
        placeholderTextColor={c.muted}
        style={{ borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 12, color: c.fg }}
        onChangeText={(next) => {
          setManual(next);
          const iso = parseCalendarInput(next);
          if (iso != null) onChange(iso || null);
        }}
      />
      <Button
        title={value ? displayCalendarDate(String(normalizePropertyDate(value))) : 'Select date'}
        accessibilityLabel={label}
        variant="secondary"
        onPress={show}
      />
      {!!value && <Button title={`Clear ${label}`} size="sm" variant="ghost" onPress={() => onChange(null)} />}
      {open && (
        <>
          <DateTimePicker value={selected} mode="date" onChange={(_, date) => date && change(date)} />
          <Button title="Done" size="sm" onPress={() => setOpen(false)} />
        </>
      )}
    </View>
  );
}
