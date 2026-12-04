import { useNativeForm } from '@/lib/native-form';
import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { displayCalendarDate, parseCalendarInput } from '@brokeriq/shared';
import { fonts, useTheme } from '@/lib/theme';
import { CalendarDays } from 'lucide-react-native';
export function DateEntryInput({
  label,
  dateMode = 'date',
  value = '',
  onChangeText,
  ...p
}: TextInputProps & { label?: string; dateMode?: 'date' | 'month' | 'datetime-local' }) {
  const { c } = useTheme();
  const nativeForm = useNativeForm();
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
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const next = dateMode === 'month' ? iso.slice(0, 7) : dateMode === 'datetime-local' ? `${iso}T${time}` : iso;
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
          if (event.type !== 'set' || !date) return;
          if (dateMode !== 'datetime-local') return choose(date);
          const selected = new Date(date);
          selected.setHours(base.getHours(), base.getMinutes(), 0, 0);
          DateTimePickerAndroid.open({
            value: selected,
            mode: 'time',
            is24Hour: true,
            onChange: (timeEvent, time) => {
              if (timeEvent.type !== 'set' || !time) return;
              selected.setHours(time.getHours(), time.getMinutes(), 0, 0);
              choose(selected);
            },
          });
        },
      });
    else setOpen(true);
  };
  return (
    <View style={{ gap: 4 }}>
      {!!label && <Text style={{ color: c.muted, fontSize: 12 }}>{label.replace(/YYYY-MM-DD/g, 'DD/MM/YYYY').replace(/YYYY-MM/g, 'MM/YYYY')}</Text>}
      <View
        style={{
          flexDirection: 'row',
          borderWidth: nativeForm ? 0 : 1,
          borderBottomWidth: nativeForm ? 1 : undefined,
          borderColor: invalid ? c.danger : c.line,
          borderRadius: nativeForm ? 0 : 10,
          backgroundColor: nativeForm ? 'transparent' : c.surface,
          alignItems: 'center',
        }}
      >
        <TextInput
          {...p}
          accessibilityLabel={p.accessibilityLabel ?? label ?? 'Date'}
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
          style={{ flex: 1, minWidth: 0, color: c.fg, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, fontFamily: fonts.body }}
        />
        <Pressable
          disabled={p.editable === false}
          accessibilityRole="button"
          accessibilityLabel={'Choose ' + (label || 'date')}
          onPress={calendar}
          style={{
            minWidth: 44,
            minHeight: 44,
            alignItems: 'center',
            justifyContent: 'center',
            borderLeftWidth: 1,
            borderColor: c.line,
          }}
        >
          <CalendarDays size={18} color={c.brand} />
        </Pressable>
      </View>
      {invalid && <Text style={{ color: c.danger, fontSize: 12 }}>Enter a valid {dateMode === 'month' ? 'MM/YYYY' : 'DD/MM/YYYY'} date.</Text>}
      {open && (
        <>
          <DateTimePicker value={base} mode={dateMode === 'datetime-local' ? 'datetime' : 'date'} is24Hour onChange={(_, date) => date && choose(date)} />
          <Pressable onPress={() => setOpen(false)}>
            <Text style={{ color: c.brand }}>Done</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
