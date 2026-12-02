import { useEffect, useState } from 'react';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Platform, TextInput } from 'react-native';
import { displayCalendarDate, parseCalendarInput, parseVisitLocalDateTime } from '@brokeriq/shared';
import { useTheme } from '@/lib/theme';
import { Button, Row, Txt } from '@/ui';
import type { DateTimeFieldProps } from './date-time-field';

export function DateTimeField({ value, onChange, dateOnly }: DateTimeFieldProps) {
  const { c } = useTheme();
  const format = (date: Date | null) =>
    date
      ? displayCalendarDate(
          `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}${dateOnly ? '' : `T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`}`,
        )
      : '';
  const [manual, setManual] = useState(format(value));
  useEffect(() => setManual(format(value)), [value?.getTime(), dateOnly]);
  const [mode, setMode] = useState<'date' | 'time' | null>(null);
  const base = value || new Date();
  return (
    <>
      <TextInput
        accessibilityLabel="Enter date manually"
        value={manual}
        placeholder={dateOnly ? 'DD/MM/YYYY' : 'DD/MM/YYYY HH:mm'}
        placeholderTextColor={c.muted}
        style={{ borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 12, color: c.fg, backgroundColor: c.surface }}
        onChangeText={(next) => {
          setManual(next);
          const iso = parseCalendarInput(next, dateOnly ? 'date' : 'datetime-local');
          if (iso === '') onChange(null);
          else if (iso) onChange(parseVisitLocalDateTime(dateOnly ? iso + 'T12:00' : iso));
        }}
      />
      <Row>
        <Button
          title={
            value
              ? displayCalendarDate(`${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`)
              : 'Choose date'
          }
          variant="secondary"
          onPress={() => setMode('date')}
        />
        {!dateOnly && (
          <Button
            title={value ? value.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : 'Choose time'}
            variant="secondary"
            onPress={() => setMode('time')}
          />
        )}
      </Row>
      {mode && (
        <DateTimePicker
          value={base}
          mode={mode}
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onDismiss={() => setMode(null)}
          onValueChange={(_, chosen) => {
            const next = new Date(base);
            if (mode === 'date') next.setFullYear(chosen.getFullYear(), chosen.getMonth(), chosen.getDate());
            else next.setHours(chosen.getHours(), chosen.getMinutes(), 0, 0);
            onChange(next);
            if (Platform.OS === 'android') setMode(null);
          }}
        />
      )}
      {mode && Platform.OS === 'ios' && <Button title="Done" onPress={() => setMode(null)} />}
      {!value && (
        <Txt v="caption" color="muted">
          {dateOnly ? 'Choose a date.' : 'Choose a date and time before saving.'}
        </Txt>
      )}
    </>
  );
}
