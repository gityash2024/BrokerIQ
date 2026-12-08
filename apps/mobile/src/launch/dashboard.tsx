import { displayCalendarDate } from '@brokeriq/shared';
import { useState } from 'react';
import { View, Pressable, useWindowDimensions } from 'react-native';
import { ScrollView } from '@/components/keyboard-scroll-view';
import Svg, { Path, Rect, Line, Circle, Text as SvgText } from 'react-native-svg';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { WorkspaceHero } from './workspace';
import { workspaceIcon } from '@/lib/workspace-icon';
import { ArrowUpRight, BarChart3, ChevronDown } from 'lucide-react-native';
import {
  type DashboardData,
  type DashboardChart,
  type DashboardMetric,
  dashboardQuerySchema,
  workspaceHrefAllowed,
  nativeDashboardPath,
} from '@brokeriq/shared';
import { useConfig } from '@/lib/config';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Button, ErrorView, Input, Sheet, Txt } from '@/ui';
const colors = ['#4f46e5', '#0369a1', '#c27817', '#b95368', '#6269ad', '#458768'];
function useDashboardDestination() {
  const { user } = useAuth();
  const { modules } = useConfig();
  return (web: string) => (workspaceHrefAllowed(modules, user?.role ?? 'PUBLIC', web) ? nativeDashboardPath(web) : null);
}
function NativeChart({ chart }: { chart: DashboardChart }) {
  const { c } = useTheme();
  const destination = useDashboardDestination();
  const [details, setDetails] = useState(false);
  const max = Math.max(1, ...chart.points.map((p) => p.value));
  const sum = chart.points.reduce((s, p) => s + p.value, 0);
  const width = 300,
    height = 100;
  let cumulative = 0;
  const line = chart.points
    .map((p, i) => `${i ? 'L' : 'M'} ${8 + (i * (width - 16)) / Math.max(chart.points.length - 1, 1)} ${height - 8 - (p.value / max) * (height - 20)}`)
    .join(' ');
  return (
    <View style={{ borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <Txt v="title" style={{ flex: 1 }}>
          {chart.title}
        </Txt>
        <Txt v="caption" color="muted">
          {chart.scope === 'current' ? 'Current' : 'Period'}
        </Txt>
      </View>
      {sum > 0 ? (
        <View accessibilityRole="image" accessibilityLabel={chart.title + ': ' + chart.points.map((p) => p.label + ' ' + p.value).join(', ')}>
          <Svg width="100%" height={chart.kind === 'donut' ? 132 : 110} viewBox={chart.kind === 'donut' ? '0 0 300 132' : '0 0 300 110'}>
            {chart.kind === 'line' ? (
              <>
                <Line x1="8" x2="292" y1="92" y2="92" stroke={c.line} />
                <Path d={line} stroke={c.brand} strokeWidth="2.5" fill="none" />
                {chart.points.map((p, i) => (
                  <Circle
                    key={p.key}
                    cx={8 + (i * 284) / Math.max(chart.points.length - 1, 1)}
                    cy={92 - (p.value / max) * 80}
                    r="3"
                    fill={c.brand}
                    onPress={destination(p.href) ? () => router.push(destination(p.href) as any) : undefined}
                  />
                ))}
              </>
            ) : chart.kind === 'bar' ? (
              chart.points.map((p, i) => (
                <Rect
                  key={p.key}
                  x={8 + (i * 284) / Math.max(chart.points.length, 1)}
                  y={92 - (p.value / max) * 80}
                  width={Math.min(32, 240 / Math.max(chart.points.length, 1))}
                  height={(p.value / max) * 80}
                  rx="4"
                  fill={colors[i % colors.length]}
                  onPress={destination(p.href) ? () => router.push(destination(p.href) as any) : undefined}
                />
              ))
            ) : (
              chart.points.map((p, i) => {
                if (p.value <= 0) return null;
                const fraction = p.value / sum;
                const offset = cumulative;
                cumulative += fraction;
                return (
                  <Circle
                    key={p.key}
                    cx="150"
                    cy="66"
                    r="44"
                    fill="none"
                    stroke={colors[i % colors.length]}
                    strokeWidth="17"
                    strokeDasharray={`${fraction * 276.46} ${276.46}`}
                    strokeDashoffset={-offset * 276.46}
                    rotation="-90"
                    origin="150,66"
                    onPress={destination(p.href) ? () => router.push(destination(p.href) as any) : undefined}
                  />
                );
              })
            )}
            {chart.kind === 'donut' && (
              <>
                <SvgText x="150" y="66" fill={c.fg} fontSize="20" fontWeight="700" textAnchor="middle">
                  {sum.toLocaleString('en-IN')}
                </SvgText>
                <SvgText x="150" y="82" fill={c.muted} fontSize="10" textAnchor="middle">
                  Total
                </SvgText>
              </>
            )}
          </Svg>
          {chart.kind === 'donut' &&
            chart.points.map((point, index) =>
              point.value > 0 ? (
                <Pressable
                  key={point.key}
                  accessibilityRole="button"
                  onPress={destination(point.href) ? () => router.push(destination(point.href) as any) : undefined}
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors[index % colors.length] }} />
                  <Txt v="small" color="muted" style={{ flex: 1 }}>
                    {point.label}
                  </Txt>
                  <Txt v="title">{point.value.toLocaleString('en-IN')}</Txt>
                  <ArrowUpRight size={14} color={c.brand} />
                </Pressable>
              ) : null,
            )}
          {chart.kind === 'line' && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt v="caption" color="muted">
                {chart.points[0]?.label}
              </Txt>
              <Txt v="caption" color="muted">
                {chart.points.at(-1)?.label}
              </Txt>
            </View>
          )}
        </View>
      ) : (
        <View style={{ alignItems: 'center', padding: 22, backgroundColor: c.surface2, borderRadius: 12, gap: 8 }}>
          <BarChart3 size={22} color={c.subtle} />
          <Txt v="small" color="muted">
            No activity recorded in this period.
          </Txt>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        onPress={() => setDetails(!details)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: c.line }}
      >
        <Txt v="caption" color="brand">
          View data & open records
        </Txt>
        <ChevronDown size={15} color={c.brand} />
      </Pressable>
      {details &&
        chart.points.map((p, i) => (
          <Pressable
            key={p.key}
            onPress={destination(p.href) ? () => router.push(destination(p.href) as any) : undefined}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors[i % colors.length] }} />
            <Txt v="small" style={{ flex: 1 }}>
              {p.label}
            </Txt>
            <Txt v="title">{p.value}</Txt>
            <ArrowUpRight size={14} color={c.brand} />
          </Pressable>
        ))}
    </View>
  );
}
function NativeMetric({ metric: m, index, compact = false, columns = 2 }: { metric: DashboardMetric; index: number; compact?: boolean; columns?: number }) {
  const { c } = useTheme();
  const destination = useDashboardDestination()(m.href);
  const { width, fontScale } = useWindowDimensions();
  const MetricIcon = workspaceIcon(m.label);
  return (
    <Pressable
      accessibilityRole={destination ? 'button' : undefined}
      disabled={!destination}
      accessibilityLabel={`${m.label}: ${m.value ?? 'Unavailable'}. ${m.definition}`}
      onPress={destination ? () => router.push(destination as any) : undefined}
      style={{
        ...(compact ? { width: 164 } : { flexGrow: 1, flexBasis: columns === 4 ? '23%' : '46%' }),
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderBottomWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
        gap: 4,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
        <View style={{ padding: 6, backgroundColor: c.surface2, borderRadius: 8 }}>
          <MetricIcon size={16} color={c.brand} />
        </View>
        <ArrowUpRight size={14} color={c.brand} />
      </View>
      <Txt v="caption" color="muted" style={{ alignSelf: 'stretch', marginTop: 4 }}>
        {m.label}
      </Txt>
      <Txt v="h2" style={{ fontSize: 27, lineHeight: 34, marginTop: 6 }}>
        {m.value === null ? '—' : m.value.toLocaleString('en-IN')}
      </Txt>
    </Pressable>
  );
}
export function useDashboardPeriod() {
  const days = useState('30');
  const custom = useState({ from: '', to: '' });
  const applied = useState<{ from: string; to: string } | null>(null);
  const error = useState('');
  return { days, custom, applied, error };
}

export function NativeDashboard({
  role,
  overview,
  period,
}: {
  role: 'broker' | 'user';
  overview?: React.ReactNode;
  period?: ReturnType<typeof useDashboardPeriod>;
}) {
  const t = useT();
  const { c } = useTheme();
  const { user } = useAuth();
  const [contentWidth, setContentWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const metricColumns = contentWidth / Math.max(1, fontScale) >= 650 ? 4 : 2;
  const [periodOpen, setPeriodOpen] = useState(false);
  const localPeriod = useDashboardPeriod();
  const {
    days: [days, setDays],
    custom: [custom, setCustom],
    applied: [applied, setApplied],
    error: [error, setError],
  } = period ?? localPeriod;
  const query = applied ? new URLSearchParams(applied).toString() : 'days=' + days;
  const q = useQuery({
    queryKey: ['enterprise-native', role, user?.id, query],
    queryFn: () => api<DashboardData>((role === 'broker' ? '/broker/dashboard/metrics' : '/me/dashboard') + '?' + query),
    refetchInterval: 60000,
  });
  const [showCustom, setShowCustom] = useState(false);
  const currentChart = q.data?.charts.find((chart) => chart.scope === 'current');
  return (
    <View onLayout={(event) => setContentWidth(event.nativeEvent.layout.width)} style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Txt v="h3">Reports & insights</Txt>
        <Button size="sm" variant="secondary" title={applied ? 'Custom period' : `${days} days`} onPress={() => setPeriodOpen(true)} />
      </View>
      <Sheet open={periodOpen} onClose={() => setPeriodOpen(false)} title="Report period" footer={<Button title="Done" onPress={() => setPeriodOpen(false)} />}>
        <Txt v="caption" color="muted">
          {role === 'broker' ? 'Your inventory, relationships and next actions.' : 'Your favourites, conversations and next visit.'}
        </Txt>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {['7', '30', '90'].map((v) => (
            <Button
              key={v}
              size="sm"
              variant={days === v && !applied ? 'primary' : 'secondary'}
              title={v + ' days'}
              onPress={() => {
                setDays(v);
                setApplied(null);
                setShowCustom(false);
              }}
            />
          ))}
          <Button size="sm" variant="secondary" title="Custom" onPress={() => setShowCustom(!showCustom)} />
        </View>
        {showCustom && (
          <View style={{ gap: 10 }}>
            <Input dateMode="date" label="From (DD/MM/YYYY)" value={custom.from} onChangeText={(from) => setCustom({ ...custom, from })} />
            <Input dateMode="date" label="To (DD/MM/YYYY)" value={custom.to} onChangeText={(to) => setCustom({ ...custom, to })} />
            <Button
              size="sm"
              title="Apply dates"
              onPress={() => {
                const parsed = dashboardQuerySchema.safeParse(custom);
                if (!parsed.success) setError(parsed.error.issues[0].message);
                else {
                  setError('');
                  setApplied(custom);
                }
              }}
            />
            {!!error && <Txt color="danger">{error}</Txt>}
          </View>
        )}
      </Sheet>
      {overview && !q.data && <View style={{ gap: 10 }}>{overview}</View>}
      {q.error && <ErrorView error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Txt color="muted">Loading your dashboard…</Txt>}
      {q.data && (
        <>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            {q.data.metrics.slice(0, 4).map((metric, index) => (
              <NativeMetric key={metric.key} metric={metric} index={index} columns={metricColumns} />
            ))}
          </View>
          {overview && <View style={{ gap: 10 }}>{overview}</View>}
          {currentChart && <NativeChart chart={currentChart} />}
          {q.data.metrics.length > 4 && (
            <>
              <Txt v="caption" color="muted">
                More insights · Swipe to explore
              </Txt>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
                {q.data.metrics.slice(4).map((metric, index) => (
                  <NativeMetric key={metric.key} metric={metric} index={index + 4} compact />
                ))}
              </ScrollView>
            </>
          )}
          <Txt v="caption" color="muted">
            {displayCalendarDate(q.data.period.from) + ' — ' + displayCalendarDate(q.data.period.to) + ' · IST'}
          </Txt>
          {q.data.charts
            .filter((chart) => chart !== currentChart)
            .map((chart) => (
              <NativeChart key={chart.key} chart={chart} />
            ))}
          <Txt v="caption" color="subtle">
            Updated {new Date(q.data.generatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
          </Txt>
        </>
      )}
    </View>
  );
}
