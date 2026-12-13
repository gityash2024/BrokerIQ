import { SHARE_MEDIA_CHOICES } from '@brokeriq/shared';
import { CompactFilterGrid } from '@/components/compact-filter-grid';
import { FilterDensityContext } from '@/lib/filter-density';
import { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { canonicalInventorySector, SHARE_FILTER_CHOICES, SHARE_FILTER_LABELS, readableValue, type ShareInventoryFilters } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { Button, Input, Txt, Chip } from '@/ui';
import { ChoiceField } from '@/launch/form';
export function ShareInventoryFilterFields({ value, onChange }: { value: ShareInventoryFilters; onChange: (next: ShareInventoryFilters) => void }) {
  const { user } = useAuth();
  const [expanded, setExpanded] = useState(''),
    [search, setSearch] = useState('');
  const sectors = useQuery({
    queryKey: ['share-available-sectors', user?.id, user?.organization?.id],
    queryFn: () => api<{ sector: string }[]>('/inventory/sectors?folderMode=AVAILABLE'),
  });
  const options = [...new Set([...(sectors.data ?? []).map((x) => canonicalInventorySector(x.sector)), ...(value.sectors ?? [])])].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  );
  const multi = (key: 'sectors' | keyof typeof SHARE_FILTER_CHOICES, label: string) => (
    <View key={key} style={{ gap: 8 }}>
      <Button
        size="sm"
        variant="secondary"
        title={`${label}${value[key]?.length ? ` (${value[key]!.length})` : ''} ▾`}
        onPress={() => setExpanded(expanded === key ? '' : key)}
      />
    </View>
  );
  return (
    <FilterDensityContext.Provider value={true}>
      <View style={{ gap: 10 }}>
        <View style={{ gap: 6 }}>
          <Txt v="caption" color="muted">
            Shareable media · Filters loaded results; All checks every matching page.
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {SHARE_MEDIA_CHOICES.map((choice) => (
              <Chip
                key={choice.value}
                label={choice.label}
                active={(value.media ?? '') === choice.value}
                onPress={() => onChange({ ...value, media: (choice.value || undefined) as ShareInventoryFilters['media'] })}
              />
            ))}
          </View>
        </View>
        <CompactFilterGrid>
          {multi('sectors', 'Sector / locality')}
          {(Object.keys(SHARE_FILTER_CHOICES) as (keyof typeof SHARE_FILTER_CHOICES)[]).map((key) => multi(key, SHARE_FILTER_LABELS[key]))}
        </CompactFilterGrid>
        {expanded &&
          (() => {
            const key = expanded as 'sectors' | keyof typeof SHARE_FILTER_CHOICES;
            const choices: readonly string[] = key === 'sectors' ? options : SHARE_FILTER_CHOICES[key];
            return (
              <View style={{ gap: 8 }}>
                {expanded === key && (
                  <>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button size="sm" variant="ghost" title="Select all" onPress={() => onChange({ ...value, [key]: choices.slice() })} />
                      <Button size="sm" variant="ghost" title="Clear" onPress={() => onChange({ ...value, [key]: [] })} />
                    </View>
                    {key === 'sectors' && <Input label="Search sectors" value={search} onChangeText={setSearch} />}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {choices
                        .filter((x) => key !== 'sectors' || x.toLowerCase().includes(search.toLowerCase()))
                        .map((x) => (
                          <Chip
                            key={x}
                            label={key === 'configurations' && /^\d+$/.test(x) ? `${x} BHK` : readableValue(x)}
                            active={!!value[key]?.includes(x)}
                            onPress={() =>
                              onChange({ ...value, [key]: value[key]?.includes(x) ? value[key]!.filter((v) => v !== x) : [...(value[key] ?? []), x] })
                            }
                          />
                        ))}
                    </View>
                  </>
                )}
              </View>
            );
          })()}
        <CompactFilterGrid>
          <Input
            budget
            budgetPurpose={value.purposes?.length === 1 ? value.purposes[0] : undefined}
            label="Minimum budget ₹"
            value={value.minBudget ?? ''}
            onChangeText={(minBudget) => onChange({ ...value, minBudget })}
          />
          <Input
            budget
            budgetPurpose={value.purposes?.length === 1 ? value.purposes[0] : undefined}
            label="Maximum budget ₹"
            value={value.maxBudget ?? ''}
            onChangeText={(maxBudget) => onChange({ ...value, maxBudget })}
          />
          <Input label="Floor" value={value.floor ?? ''} onChangeText={(floor) => onChange({ ...value, floor })} />
          {(['minArea', 'maxArea'] as const).map((key) => (
            <Input
              area
              areaUnit={value.areaUnit}
              key={key}
              label={key === 'minArea' ? 'Minimum area' : 'Maximum area'}
              keyboardType="decimal-pad"
              value={value[key] ?? ''}
              onChangeText={(next) => onChange({ ...value, [key]: next, areaUnit: value.areaUnit || 'SQ_FT' })}
            />
          ))}
          <ChoiceField
            label="Area unit"
            value={value.areaUnit || null}
            choices={['SQ_FT', 'SQ_YD', 'SQ_M', 'ACRE', 'HECTARE']}
            onChange={(areaUnit) => onChange({ ...value, areaUnit: areaUnit || '' })}
          />
        </CompactFilterGrid>
        <Button size="sm" title="Reset filters" variant="ghost" onPress={() => onChange({})} />
      </View>
    </FilterDensityContext.Provider>
  );
}
