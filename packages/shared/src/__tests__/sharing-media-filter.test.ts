import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesSharingMedia, shareInventoryFilterQuery } from '../share-inventory-filters';

test('media filters use only currently projected shareable media and preserve independent grade/budget filters', () => {
  const photo = 'https://example.test/photo.jpg',
    video = 'https://res.cloudinary.com/isolated/video/upload/property.mp4';
  assert.equal(matchesSharingMedia({ photoUrls: [photo] }, 'PHOTOS'), true);
  assert.equal(matchesSharingMedia({ videoUrls: [video] }, 'VIDEOS'), true);
  assert.equal(matchesSharingMedia({ photoUrls: [photo], videoUrls: [video] }, 'BOTH'), true);
  assert.equal(matchesSharingMedia({ photoUrls: [photo] }, 'BOTH'), false);
  assert.equal(matchesSharingMedia({ photoUrls: ['https://api.example/api/media/f/private/photo'] }, 'PHOTOS'), false);
  assert.equal(matchesSharingMedia({ photoUrls: [], videoUrls: [], agentCoverPhotoUrl: photo } as any, 'NONE'), true);
  const query = shareInventoryFilterQuery({ grades: ['A+—Ultra Luxury'], minBudget: '40000', media: 'VIDEOS' });
  assert.equal(query.minBudget, '40000');
  assert.deepEqual(JSON.parse(query.detailFilters), { propertyGrade: ['A+—Ultra Luxury'] });
  assert.equal('hasPhotos' in query, false);
  assert.equal('hasVideos' in query, false); // No unprojected server-side source-media inference.
});
