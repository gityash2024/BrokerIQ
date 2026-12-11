import React from 'react';
import { InventoryHighlights } from '@/components/inventory-highlights';
import type { LedgerItem } from '@brokeriq/shared';
const { act, create } = require('react-test-renderer');
jest.mock('lucide-react-native', () => ({ ArrowUpDown: () => null, Images: () => null, UsersRound: () => null, Video: () => null }));
jest.mock('@/lib/theme', () => ({ useTheme: () => ({ c: { surface2: '#f1edff', brand: '#6040cc' } }) }));
jest.mock('@/lib/i18n', () => ({ useT: () => (value: string) => value }));
jest.mock('@/ui', () => ({ Txt: require('react-native').Text }));
let tree: any;
afterEach(() => act(() => tree?.unmount()));
const photo = 'https://brokeriq.example/api/media/f/listing/org/photo.jpg';
const video = 'https://brokeriq.example/api/media/f/listing/org/video.mp4';
function labels(item: Partial<LedgerItem>) {
  act(() => {
    tree = create(<InventoryHighlights item={item as LedgerItem} />);
  });
  return tree.root.findAll((node: any) => node.props.accessible === true && node.props.accessibilityLabel).map((node: any) => node.props.accessibilityLabel);
}
it.each([
  [{ photoUrls: [photo] }, 'Photos'],
  [{ videoUrls: [video] }, 'Video'],
  [{ photoUrls: [photo], videoUrls: [video] }, 'Photos + video'],
])('shows the actual projected media combination', (item, expected) => {
  expect(labels(item)).toContain(expected);
});
it('retains lift and all actual tenant types as compact facts', () => {
  const result = labels({ amenities: ['LIFT'], details: { tenantTypes: ['FAMILY', 'BACHELORS'] } });
  expect(result).toEqual(expect.arrayContaining(['Lift', 'Family · Bachelors']));
});
it('does not turn an authorized cover or unknown amenities into gallery access or invented lift facts', () => {
  expect(labels({ agentCoverPhotoUrl: photo, photoUrls: [], videoUrls: [], details: {} })).toEqual([]);
});
it('reflects a refreshed Half projection without retaining old Full media indicators', () => {
  labels({ photoUrls: [photo], videoUrls: [video], detailAccessMode: 'FULL' });
  act(() => tree.update(<InventoryHighlights item={{ photoUrls: [], videoUrls: [video], detailAccessMode: 'HALF' } as unknown as LedgerItem} />));
  const values = tree.root
    .findAll((node: any) => node.props.accessible === true && node.props.accessibilityLabel)
    .map((node: any) => node.props.accessibilityLabel);
  expect(values).toContain('Video');
  expect(values).not.toContain('Photos + video');
});
