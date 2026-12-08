import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { compatibleInboxPlayback } from './inbox-playback';

describe('private compatibility playback', () => {
  it('converts real audio bytes to playable MP3 without any URL input', async () => {
    const input = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', '-f', 'wav', 'pipe:1']);
    const result = await compatibleInboxPlayback('audio/wav', input);
    expect(result.contentType).toBe('audio/mpeg');
    expect(result.body.length).toBeGreaterThan(1000);
    expect(result.body.subarray(0, 3).toString()).toBe('ID3');
  });
  it('converts real video with browser-compatible H264/AAC and fragmented MP4', async () => {
    const input = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=size=160x120:rate=10:duration=0.5',
      '-c:v',
      'mpeg4',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ]);
    const result = await compatibleInboxPlayback('video/mp4', input);
    expect(result.contentType).toBe('video/mp4');
    expect(result.body.subarray(4, 8).toString()).toBe('ftyp');
    expect(result.body.includes(Buffer.from('avc1'))).toBe(true);
  });
  it('supports ordinary non-faststart MP4 with metadata at the end', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'brokeriq-mp4-fixture-'));
    try {
      const file = join(fixture, 'clip.mp4');
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=480x320:rate=10:duration=2', '-c:v', 'mpeg4', '-q:v', '3', file]);
      const input = await readFile(file);
      expect(input.indexOf(Buffer.from('moov'))).toBeGreaterThan(input.indexOf(Buffer.from('mdat')));
      const result = await compatibleInboxPlayback('video/mp4', input);
      expect(result.contentType).toBe('video/mp4');
      expect(result.body.includes(Buffer.from('avc1'))).toBe(true);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });
  it('does not follow playlists disguised as media to remote or local files', async () => {
    const playlist = Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nhttp://127.0.0.1/private\n#EXT-X-ENDLIST');
    await expect(compatibleInboxPlayback('audio/ogg', playlist)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects unsupported formats, large input and parallel expensive conversion', async () => {
    await expect(compatibleInboxPlayback('text/html', Buffer.from('<html>'))).rejects.toBeInstanceOf(BadRequestException);
    await expect(compatibleInboxPlayback('audio/ogg', Buffer.alloc(32 * 1024 * 1024 + 1))).rejects.toBeInstanceOf(BadRequestException);
    const first = compatibleInboxPlayback('audio/ogg', Buffer.from('not real audio'));
    const failure = expect(first).rejects.toBeInstanceOf(BadRequestException);
    await expect(compatibleInboxPlayback('audio/ogg', Buffer.from('second'))).rejects.toBeInstanceOf(ServiceUnavailableException);
    await failure;
  });
});
