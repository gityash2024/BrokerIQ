import { useEffect, useState } from 'react';
import { displayCalendarDate, parseCalendarInput, parseVisitLocalDateTime } from '@brokeriq/shared';
import { Input, Txt } from '@/ui';
export interface DateTimeFieldProps {
  value: Date | null;
  onChange: (value: Date | null) => void;
  dateOnly?: boolean;
}
export function dateTimeInput(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
export function DateTimeField({ value, onChange, dateOnly }: DateTimeFieldProps) {
  const format = (date: Date) => displayCalendarDate(dateOnly ? dateTimeInput(date).slice(0, 10) : dateTimeInput(date));
  const [input, setInput] = useState(value ? format(value) : '');
  useEffect(() => {
    if (value) setInput(format(value));
  }, [value?.getTime(), dateOnly]);
  return (
    <>
      <Input
        value={input}
        onChangeText={(v) => {
          setInput(v);
          const iso = parseCalendarInput(v, dateOnly ? 'date' : 'datetime-local');
          if (iso === '') onChange(null);
          else if (iso) onChange(parseVisitLocalDateTime(dateOnly ? iso + 'T12:00' : iso));
        }}
        placeholder={dateOnly ? 'DD/MM/YYYY' : 'DD/MM/YYYY HH:mm'}
      />
      <Txt v="caption" color="muted">
        {dateOnly ? 'Date (DD/MM/YYYY)' : 'Date & time (24-hour clock)'}
      </Txt>
    </>
  );
}
