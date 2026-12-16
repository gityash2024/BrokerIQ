import { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Scale } from 'lucide-react-native';
import { FURNISHING_LABELS, formatINR, type FairRentEstimate as Estimate, type Furnishing, type LocalityListItem } from '@brokeriq/shared';
import { api } from '@/lib/api';
import { useFlag } from '@/lib/config';
import { useTheme } from '@/lib/theme';
import { Button, Card, Chip, Input, Loader, Row, Txt } from '@/ui';

const VERDICT = { LOW: ['आस-पास से सस्ता', '#059669'], FAIR: ['Fair rent', '#4F46E5'], HIGH: ['आस-पास से महँगा', '#D97706'] } as const;
const fetchEstimate = (localityId: string, bedrooms: number, furnishing?: string | null, price?: number | null) =>
  api<Estimate>(
    `/public/fair-rent?localityId=${encodeURIComponent(localityId)}&bedrooms=${bedrooms}${furnishing ? `&furnishing=${furnishing}` : ''}${price ? `&price=${price}` : ''}`,
    { auth: false },
  );

function Summary({ e }: { e: Estimate }) {
  return (
    <Txt v="small" color="muted">
      {`${e.scope === 'LOCALITY' ? e.locality : `${e.zone} zone`} · ${e.bedrooms} BHK: आम किराया ${formatINR(e.p25)} – ${formatINR(e.p75)} (median ${formatINR(e.median)}) · ${e.samples} published asking rents, पिछले 12 महीने`}
    </Txt>
  );
}

/** Property screen: "क्या यह rent fair है?" */
export function FairRentCard({
  l,
}: {
  l: { purpose: string; category: string; bedrooms: number | null; price: number; furnishing: string | null; locality: { id: string } };
}) {
  const on = useFlag('fair_rent');
  const enabled = on && l.purpose === 'RENT' && l.category === 'RESIDENTIAL' && !!l.bedrooms && !!l.locality?.id;
  const q = useQuery({
    queryKey: ['fair-rent', l.locality?.id, l.bedrooms, l.furnishing, l.price],
    queryFn: () => fetchEstimate(l.locality.id, l.bedrooms!, l.furnishing, l.price),
    enabled,
    staleTime: 600_000,
  });
  const { c } = useTheme();
  if (!enabled || !q.data?.enough) return null;
  const v = q.data.verdict ? VERDICT[q.data.verdict] : null;
  return (
    <Card style={{ padding: 14, gap: 6 }}>
      <Row>
        <Scale size={18} color={c.brand} />
        <Txt v="bodyStrong" style={{ flex: 1 }}>
          क्या यह rent fair है?
        </Txt>
        {v && (
          <Txt v="bodyStrong" style={{ color: v[1] }}>
            {v[0]}
          </Txt>
        )}
      </Row>
      <Summary e={q.data} />
    </Card>
  );
}

const OPTIONS = Object.entries(FURNISHING_LABELS) as [Furnishing, string][];

export function FairRentTool() {
  const enabled = useFlag('fair_rent');
  const locs = useQuery({
    queryKey: ['localities-all'],
    queryFn: () => api<LocalityListItem[]>('/public/localities', { auth: false }),
    enabled,
    staleTime: 600_000,
  });
  const [search, setSearch] = useState('');
  const [locality, setLocality] = useState<LocalityListItem | null>(null);
  const [bhk, setBhk] = useState(2);
  const [furnishing, setFurnishing] = useState<Furnishing | null>(null);
  const [price, setPrice] = useState('');
  const [asked, setAsked] = useState<{ id: string; bedrooms: number; furnishing: Furnishing | null; price: number | null } | null>(null);
  const q = useQuery({
    queryKey: ['fair-rent-tool', asked],
    queryFn: () => fetchEstimate(asked!.id, asked!.bedrooms, asked!.furnishing, asked!.price),
    enabled: enabled && !!asked,
  });
  const results = (locs.data ?? []).filter((entry) => entry.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 10);
  const e = q.data;
  const verdict = e?.verdict ? VERDICT[e.verdict] : null;
  if (!enabled) return <Txt color="muted">Fair rent checker is currently unavailable.</Txt>;
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: 16, gap: 10 }}>
        <Input
          label="Sector / locality"
          placeholder="Search by name"
          value={search}
          onChangeText={(text) => {
            setSearch(text);
            setLocality(null);
          }}
        />
        {locs.isLoading && <Loader />}
        {locs.isError && <Button title="Retry localities" size="sm" onPress={() => void locs.refetch()} />}
        {!locality && results.length > 0 && (
          <Row wrap>
            {results.map((entry) => (
              <Chip
                key={entry.id}
                label={entry.name}
                onPress={() => {
                  setLocality(entry);
                  setSearch(entry.name);
                }}
              />
            ))}
          </Row>
        )}
        {!locality && search.length > 0 && locs.isSuccess && !results.length && <Txt color="muted">No matching locality</Txt>}
        <Txt v="caption" color="muted">
          Bedrooms
        </Txt>
        <Row wrap>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((bedrooms) => (
            <Chip key={bedrooms} label={`${bedrooms} BHK`} active={bhk === bedrooms} onPress={() => setBhk(bedrooms)} />
          ))}
        </Row>
        <Txt v="caption" color="muted">
          Furnishing
        </Txt>
        <Row wrap>
          <Chip label="Any" active={furnishing === null} onPress={() => setFurnishing(null)} />
          {OPTIONS.map(([value, label]) => (
            <Chip key={value} label={label} active={value === furnishing} onPress={() => setFurnishing(value)} />
          ))}
        </Row>
        <Input
          label="Asking rent (optional)"
          placeholder="₹ per month"
          keyboardType="number-pad"
          maxLength={9}
          value={price}
          onChangeText={(value) => setPrice(value.replace(/\D/g, ''))}
        />
        <Button
          title="Check rent"
          disabled={!locality}
          onPress={() => locality && setAsked({ id: locality.id, bedrooms: bhk, furnishing, price: Number(price) || null })}
        />
      </Card>
      {q.isLoading && <Loader />}
      {q.isError && <Button title="Retry estimate" variant="secondary" size="sm" onPress={() => void q.refetch()} />}
      {e && (
        <Card style={{ padding: 16, gap: 6 }}>
          {e.enough ? (
            <>
              <Txt v="caption" color="muted">
                Median asking rent
              </Txt>
              <Txt v="h1" color="brand">
                {formatINR(e.median)}
              </Txt>
              <Summary e={e} />
              {e.requestedFurnishing && (
                <Txt v="small" color="muted">
                  {e.furnishingApplied ? 'Same furnishing' : 'All furnishing types · Too few listings with the selected furnishing'}
                </Txt>
              )}
              {verdict && (
                <Txt v="bodyStrong" color={verdict[1]}>
                  {verdict[0]}
                </Txt>
              )}
            </>
          ) : (
            <Txt>Too few comparable listings ({e.samples}) for this estimate.</Txt>
          )}
        </Card>
      )}
    </View>
  );
}
