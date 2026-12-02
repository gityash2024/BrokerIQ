import { parseCalendarInput, parseVisitLocalDateTime } from '@brokeriq/shared';
import { Input } from '@/ui';
export interface DateTimeFieldProps {
  value: Date | null;
  onChange: (value: Date | null) => void;
  dateOnly?: boolean;
}
export function dateTimeInput(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
export function DateTimeField({ value, onChange, dateOnly }: DateTimeFieldProps) {
  return (
    <Input
      dateMode={dateOnly ? 'date' : 'datetime-local'}
      value={value ? (dateOnly ? dateTimeInput(value).slice(0, 10) : dateTimeInput(value)) : ''}
      onChangeText={(next) => {
        if (!next) return onChange(null);
        const iso = parseCalendarInput(next, dateOnly ? 'date' : 'datetime-local');
        if (iso) onChange(parseVisitLocalDateTime(dateOnly ? iso + 'T12:00' : iso));
      }}
    />
  );
}
