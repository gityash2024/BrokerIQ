import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useT } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { Card, Row, Txt } from '@/ui';

export function ReportMetric({
  label,
  value,
  hint,
  icon,
  tone,
  onPress,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  tone?: string;
  onPress?: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const content = (
    <>
      <Row gap={6} style={{ minWidth: 0 }}>
        {icon}
        <Txt v="caption" color="muted" style={{ flex: 1, minWidth: 0 }}>
          {label}
        </Txt>
        {onPress && <ChevronRight size={14} color={c.subtle} />}
      </Row>
      <Txt translate={false} v="h3" style={{ color: tone ?? c.fg, fontSize: 21, lineHeight: 27, fontVariant: ['tabular-nums'] }}>
        {value}
      </Txt>
      {!!hint && (
        <Txt v="caption" color="muted">
          {hint}
        </Txt>
      )}
    </>
  );
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1, minWidth: 0 }}>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t(label)}: ${value}`}
          onPress={onPress}
          style={({ pressed }) => ({
            flex: 1,
            padding: 12,
            gap: 5,
            borderWidth: 1,
            borderRadius: 18,
            borderColor: c.line,
            backgroundColor: pressed ? c.surface2 : c.surface,
          })}
        >
          {content}
        </Pressable>
      ) : (
        <Card style={{ flex: 1, padding: 12, gap: 5, borderRadius: 18 }}>{content}</Card>
      )}
    </View>
  );
}

export function ReportBar({
  label,
  value,
  max,
  color,
  detail,
  onPress,
  rawLabel,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  detail?: string;
  onPress?: () => void;
  rawLabel?: boolean;
}) {
  const { c } = useTheme();
  const t = useT();
  const content = (
    <View style={{ gap: 6, flex: 1, minWidth: 0 }}>
      <Row gap={8} style={{ alignItems: 'flex-start' }}>
        <Txt translate={!rawLabel} v="caption" style={{ flex: 1, minWidth: 0 }}>
          {label}
        </Txt>
        <Txt translate={false} v="caption" style={{ fontVariant: ['tabular-nums'] }}>
          {value}
        </Txt>
        {onPress && <ChevronRight size={14} color={c.subtle} />}
      </Row>
      <View style={{ height: 5, borderRadius: 5, backgroundColor: c.surface2, overflow: 'hidden' }}>
        <View style={{ height: 5, borderRadius: 5, width: `${Math.min(100, Math.max(0, (value / Math.max(1, max)) * 100))}%`, backgroundColor: color }} />
      </View>
      {!!detail && (
        <Txt translate={false} v="caption" color="muted">
          {detail}
        </Txt>
      )}
    </View>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${rawLabel ? label : t(label)}: ${value}`}
      onPress={onPress}
      style={{ minHeight: 44, paddingVertical: 5 }}
    >
      {content}
    </Pressable>
  ) : (
    <View style={{ paddingVertical: 5 }}>{content}</View>
  );
}

export function ReportSection({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card style={{ padding: 12, gap: 8, borderRadius: 18 }}>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="bodyStrong">{title}</Txt>
          {!!hint && (
            <Txt v="caption" color="muted" style={{ marginTop: 2 }}>
              {hint}
            </Txt>
          )}
        </View>
        {action}
      </Row>
      {children}
    </Card>
  );
}
