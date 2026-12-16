import { FairRentTool } from '@/components/fair-rent';
import { Header, Screen } from '@/ui';

export default function FairRentScreen() {
  return (
    <Screen edges={['top', 'bottom']} keyboard>
      <Header title="Fair rent checker" subtitle="Compare published asking rents in your area" />
      <FairRentTool />
    </Screen>
  );
}
