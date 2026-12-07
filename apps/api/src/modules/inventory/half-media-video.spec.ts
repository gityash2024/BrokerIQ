import { BadRequestException } from '@nestjs/common';
import { sanitizeHalfVideo } from './half-media-video';

describe('Half video fail-closed processing', () => {
  it('rejects an empty video without invoking a converter', async () => {
    await expect(sanitizeHalfVideo(Buffer.alloc(0))).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects invalid real bytes without returning the original or subprocess diagnostics', async () => {
    await expect(sanitizeHalfVideo(Buffer.from('not a video PRIVATE-9812340987'))).rejects.toThrow(
      'Video privacy processing failed. The original video was preserved.',
    );
  });
  it('returns structured missing-integration errors when the converter is unavailable', async () => {
    const previous = process.env.PROPERTY_VIDEO_FFPROBE;
    process.env.PROPERTY_VIDEO_FFPROBE = '/brokeriq-test-missing-ffprobe';
    try {
      let convert!: typeof sanitizeHalfVideo;
      jest.isolateModules(() => {
        convert = require('./half-media-video').sanitizeHalfVideo;
      });
      try {
        await convert(Buffer.from('source'));
        throw new Error('Expected missing integration');
      } catch (error) {
        const result = (error as { getResponse: () => any }).getResponse();
        expect(result).toMatchObject({ statusCode: 424, code: 'INTEGRATION_NOT_CONFIGURED', integration: { key: 'property_video' } });
        expect(result.message).not.toContain('/brokeriq-test');
      }
    } finally {
      if (previous === undefined) delete process.env.PROPERTY_VIDEO_FFPROBE;
      else process.env.PROPERTY_VIDEO_FFPROBE = previous;
    }
  });
});
