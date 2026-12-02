import { CompactFilterGrid } from '@/components/compact-filter-grid';
import { View } from 'react-native';
import { clientBedroomChoices, type ClientRequirementFilterDraft } from '@brokeriq/shared';
import { ChoiceField } from './form';
import { Input } from '@/ui';

export function NativeClientRequirementFilterFields({
  value,
  onChange,
}: {
  value: ClientRequirementFilterDraft;
  onChange: (filters: ClientRequirementFilterDraft) => void;
}) {
  return (
    <CompactFilterGrid>
      <ChoiceField
        label="BHK"
        value={value.bedrooms}
        choices={[...clientBedroomChoices]}
        labels={Object.fromEntries(clientBedroomChoices.map((rooms) => [rooms, `${rooms} BHK`]))}
        onChange={(bedrooms) => onChange({ ...value, bedrooms: bedrooms ?? '' })}
        emptyLabel="Any BHK"
      />
      <Input
        budget
        label="Minimum budget (₹)"
        value={value.minBudget}
        keyboardType="decimal-pad"
        onChangeText={(minBudget) => onChange({ ...value, minBudget })}
      />
      <Input
        budget
        label="Maximum budget (₹)"
        value={value.maxBudget}
        keyboardType="decimal-pad"
        onChangeText={(maxBudget) => onChange({ ...value, maxBudget })}
      />
    </CompactFilterGrid>
  );
}
