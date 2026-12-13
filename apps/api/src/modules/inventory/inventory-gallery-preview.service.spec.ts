import { InventoryGalleryPreviewService } from './inventory-gallery-preview.service';

describe('Authorized gallery preview sources', () => {
  const fetchBefore = global.fetch;
  afterEach(() => {
    global.fetch = fetchBefore;
  });
  it('never fetches internal hosts, arbitrary sites, private file kinds or credential-bearing media URLs', async () => {
    const fetch = jest.fn();
    global.fetch = fetch;
    const read = jest.fn();
    const service = new InventoryGalleryPreviewService({ read } as any, {} as any, {} as any);
    for (const source of [
      'http://169.254.169.254/latest/meta-data',
      'https://example.com/room.jpg',
      'https://u:p@res.cloudinary.com/firm/image/upload/room.jpg',
      'https://res.cloudinary.com/firm/raw/upload/file',
      'http://127.0.0.1/api/media/f/chat/agent/202612/12345678901234567890',
    ]) {
      await expect(service.image({ photos: [source], videos: [] })).rejects.toThrow('Property preview unavailable');
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
});
