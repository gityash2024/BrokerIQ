import { leadDialUrl } from '@brokeriq/shared';
import { JumpFlatList } from '@/components/list-jump';
import { useCallback, useState } from 'react';
import { BackHandler, Linking, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react-native';
import { LEAD_STAGES, LEAD_STAGE_COLORS, LEAD_STAGE_LABELS, hasDelegatedAccess, formatPriceShort, timeAgo, type LeadStage } from '@brokeriq/shared';
import { api, patch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showError } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { useTheme } from '@/lib/theme';
import { SourceBadge, TempBadge } from '@/components/crm';
import { LeadContactActions } from '@/components/lead-contact-actions';
import { Button, Chip, ErrorView, Header, Loader, PressableScale, Row, Screen, Sheet, Txt } from '@/ui';

export default function Pipeline() {
  const { width } = useWindowDimensions();
  const { c } = useTheme();
  const qc = useQueryClient();
  const canEdit = hasDelegatedAccess(useAuth().user, 'leads', 'edit');
  const q = useQuery({ queryKey: ['kanban'], queryFn: () => api<any[]>('/leads/kanban?compact=true'), retry: false });
  const [move, setMove] = useState<any>(null);
  useFocusEffect(
    useCallback(() => {
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        if (router.canGoBack()) return false;
        router.replace('/(broker)/leads');
        return true;
      });
      return () => listener.remove();
    }, []),
  );
  const doMove = async (lead: any, to: LeadStage) => {
    setMove(null);
    if (to === 'SHORTLISTED') return router.push({ pathname: '/lead/[id]', params: { id: lead.id, tab: 'shortlist' } });
    if (to === 'LOST' || to === 'WON' || to === 'NOT_INTERESTED') return router.push(`/lead/${lead.id}`);
    try {
      await patch(`/leads/${lead.id}/stage`, { stage: to });
      toast.success(`${lead.name} → ${LEAD_STAGE_LABELS[to]}`);
      qc.invalidateQueries({ queryKey: ['kanban'] });
      qc.invalidateQueries({ queryKey: ['broker-dashboard'] });
    } catch (e) {
      showError(e);
    }
  };
  return (
    <Screen scroll={false} padded={false} edges={['top', 'bottom']}>
      <Header title="Pipeline" subtitle="Card पर long-press करके stage बदलें" backFallback="/(broker)/leads" />
      {q.isPending ? (
        <Loader />
      ) : q.isError && !q.data ? (
        <ErrorView error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <JumpFlatList
          horizontal
          pagingEnabled
          snapToInterval={width * 0.82 + 12}
          nestedScrollEnabled
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={3}
          decelerationRate="fast"
          data={q.data ?? []}
          keyExtractor={(x) => x.stage}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 24 }}
          renderItem={({ item: col }) => {
            const color = LEAD_STAGE_COLORS[col.stage as LeadStage];
            return (
              <View style={{ width: width * 0.82, backgroundColor: c.surface2, borderRadius: 22, padding: 10 }}>
                <Row style={{ padding: 6, justifyContent: 'space-between' }}>
                  <Row gap={6}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
                    <Txt v="h3">{col.label}</Txt>
                  </Row>
                  <Txt v="bodyStrong" color="muted">
                    {col.count}
                  </Txt>
                </Row>
                <JumpFlatList<(typeof col.items)[number]>
                  data={col.items}
                  nestedScrollEnabled
                  initialNumToRender={5}
                  maxToRenderPerBatch={5}
                  windowSize={5}
                  keyExtractor={(x) => x.id}
                  contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
                  renderItem={({ item: l }) => {
                    const dialUrl = leadDialUrl(l.phone);
                    return (
                      <View style={{ padding: 12, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 6 }}>
                        <PressableScale
                          accessibilityRole="button"
                          accessibilityLabel={`Open lead ${l.name || l.reference || ''}`}
                          onPress={() => router.push(`/lead/${l.id}`)}
                          onLongPress={canEdit ? () => setMove(l) : undefined}
                          delayLongPress={250}
                          style={{ gap: 6 }}
                        >
                          <Row style={{ justifyContent: 'space-between' }}>
                            <Txt v="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                              {l.name || l.phone}
                            </Txt>
                            <TempBadge t={l.temperature} />
                          </Row>
                          <Txt v="caption" color="muted" numberOfLines={1}>
                            {[
                              l.requirement?.bedrooms?.length ? `${l.requirement.bedrooms.join('/')} BHK` : null,
                              l.requirement?.maxBudget ? `≤ ${formatPriceShort(l.requirement.maxBudget)}` : null,
                              l.listing?.title,
                              l.reference,
                            ]
                              .filter(Boolean)
                              .join(' · ') || l.phone}
                          </Txt>
                          <Row style={{ justifyContent: 'space-between' }}>
                            <SourceBadge source={l.source} />
                            <Txt v="caption" color="subtle">
                              {timeAgo(l.lastActivityAt ?? l.createdAt)}
                            </Txt>
                          </Row>
                        </PressableScale>
                        <Row wrap gap={6}>
                          {!!dialUrl && <Chip label="Call" onPress={() => void Linking.openURL(dialUrl).catch(showError)} />}
                          <LeadContactActions lead={l} />
                          <Button title="Move stage" access={canEdit} size="sm" variant="secondary" onPress={() => setMove(l)} />
                        </Row>
                      </View>
                    );
                  }}
                  ListFooterComponent={
                    col.count > col.items.length ? (
                      <Button
                        title={`+${col.count - col.items.length} और देखें`}
                        variant="secondary"
                        onPress={() => router.push({ pathname: '/(broker)/leads', params: { stage: col.stage } })}
                      />
                    ) : null
                  }
                  ListEmptyComponent={
                    <Txt v="small" color="subtle" style={{ padding: 16, textAlign: 'center' }}>
                      खाली
                    </Txt>
                  }
                />
              </View>
            );
          }}
        />
      )}
      <Sheet open={!!move} onClose={() => setMove(null)} title={move ? `${move.name} → stage` : ''}>
        <Row wrap>
          {LEAD_STAGES.filter((s) => s !== 'PHOTOS_SHARED' && s !== move?.stage && (s !== 'SHORTLISTED' || move?.hasCompletedVisit)).map((s) => (
            <Chip
              key={s}
              label={LEAD_STAGE_LABELS[s as LeadStage]}
              color={LEAD_STAGE_COLORS[s as LeadStage]}
              active
              onPress={() => doMove(move, s as LeadStage)}
              icon={<ArrowRight size={13} color={LEAD_STAGE_COLORS[s as LeadStage]} />}
            />
          ))}
        </Row>
      </Sheet>
    </Screen>
  );
}
