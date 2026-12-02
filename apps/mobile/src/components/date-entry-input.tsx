import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { displayCalendarDate, parseCalendarInput } from '@brokeriq/shared';
import { useTheme } from '@/lib/theme';
export function DateEntryInput({
  label,
  dateMode = 'date',
  value = '',
  onChangeText,
  ...p
}: TextInputProps & { label?: string; dateMode?: 'date' | 'month' | 'datetime-local' }) {
  const { c } = useTheme();
  const show = (v: string) => (dateMode === 'month' ? v.replace(/^(\d{4})-(\d{2})$/, '$2/$1') : displayCalendarDate(v));
  const [draft, setDraft] = useState(show(value)),
    [open, setOpen] = useState(false),
    [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setDraft(show(value));
    setInvalid(false);
  }, [value, dateMode]);
  const base = parseCalendarInput(value, dateMode)
    ? new Date(value + (dateMode === 'month' ? '-01T12:00:00' : dateMode === 'date' ? 'T12:00:00' : ':00'))
    : new Date();
  const choose = (date: Date) => {
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const next = dateMode === 'month' ? iso.slice(0, 7) : iso;
    onChangeText?.(next);
    setDraft(show(next));
    setInvalid(false);
  };
  const calendar = () => {
    if (Platform.OS === 'android')
      DateTimePickerAndroid.open({
        value: base,
        mode: 'date',
        onChange: (event, date) => {
          if (event.type === 'set' && date) choose(date);
        },
      });
    else setOpen(true);
  };
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={{ color: c.muted, fontSize: 12 }}>{label.replace(/YYYY-MM-DD/g, 'DD/MM/YYYY').replace(/YYYY-MM/g, 'MM/YYYY')}</Text>}
      <View
        style={{
          flexDirection: 'row',
          borderWidth: 1.5,
          borderColor: invalid ? c.danger : c.line,
          borderRadius: 14,
          backgroundColor: c.surface,
          alignItems: 'center',
        }}
      >
        <TextInput
          {...p}
          value={draft}
          onChangeText={(next) => {
            setDraft(next);
            const parsed = parseCalendarInput(next, dateMode);
            setInvalid(parsed == null);
            if (parsed != null) onChangeText?.(parsed);
          }}
          keyboardType="default"
          placeholder={dateMode === 'month' ? 'MM/YYYY' : dateMode === 'datetime-local' ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY'}
          placeholderTextColor={c.muted}
          style={{ flex: 1, minWidth: 0, color: c.fg, padding: 12, fontSize: 15 }}
        />
        <Pressable
          disabled={p.editable === false}
          accessibilityRole="button"
          accessibilityLabel={'Choose ' + (label || 'date')}
          onPress={calendar}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderColor: c.line }}
        >
          <Text style={{ color: c.brand, fontSize: 20 }}>▦</Text>
        </Pressable>
      </View>
      {invalid && <Text style={{ color: c.danger, fontSize: 12 }}>Enter a valid {dateMode === 'month' ? 'MM/YYYY' : 'DD/MM/YYYY'} date.</Text>}
      {open && (
        <>
          <DateTimePicker value={base} mode="date" onChange={(_, date) => date && choose(date)} />
          <Pressable onPress={() => setOpen(false)}>
            <Text style={{ color: c.brand }}>Done</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
