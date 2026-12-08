import { useLocalSearchParams } from 'expo-router';
import { NativeDealEditor } from '@/components/deal-editor';
export default function EditDeal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <NativeDealEditor id={id} />;
}
