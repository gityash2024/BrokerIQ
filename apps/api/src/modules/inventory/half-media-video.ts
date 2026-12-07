import { BadRequestException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { env } from '../../config/env';
import { IntegrationNotConfiguredException } from '../../common/exceptions';

export const HALF_VIDEO_LIMIT = 100 * 1024 * 1024;
const exec = promisify(execFile);
const binary = (name: 'ffmpeg' | 'ffprobe') => {
  const configured = name === 'ffmpeg' ? env().PROPERTY_VIDEO_FFMPEG : env().PROPERTY_VIDEO_FFPROBE;
  const scoped = '/opt/brokeriq/runtime/property-video/bin/' + name;
  return configured ?? (existsSync(scoped) ? scoped : name);
};
const inputOptions = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi'];
let active = 0;

/** Re-encoding removes camera/container/bitstream metadata without synthesizing visual or audio content. */
export async function sanitizeHalfVideo(source: Buffer): Promise<Buffer> {
  if (!source.length || source.length > HALF_VIDEO_LIMIT) throw new BadRequestException('Video exceeds the 100 MB limit');
  if (active >= 2) throw new BadRequestException('Video privacy processing is busy. Retry shortly.');
  active++;
  let work: string | undefined;
  try {
    work = await mkdtemp(join(tmpdir(), 'brokeriq-half-video-'));
    const input = join(work, 'source');
    const output = join(work, 'sanitized.mp4');
    await writeFile(input, source, { mode: 0o600 });
    const probe = await exec(
      binary('ffprobe'),
      ['-v', 'error', ...inputOptions, '-show_entries', 'format=duration:stream=codec_type,width,height,channels', '-of', 'json', input],
      { timeout: 15_000, maxBuffer: 65536 },
    );
    const info = JSON.parse(probe.stdout) as {
      format?: { duration?: string };
      streams?: { codec_type?: string; width?: number; height?: number; channels?: number }[];
    };
    const duration = Number(info.format?.duration);
    const video = info.streams?.filter((stream) => stream.codec_type === 'video');
    const audio = info.streams?.filter((stream) => stream.codec_type === 'audio') ?? [];
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 600 ||
      video?.length !== 1 ||
      !video[0].width ||
      !video[0].height ||
      video[0].width > 4096 ||
      video[0].height > 4096 ||
      video[0].width * video[0].height > 16_000_000 ||
      audio.length > 4 ||
      audio.some((stream) => !stream.channels || stream.channels > 8)
    )
      throw new BadRequestException('Video privacy processing supports one video track, up to four audio tracks and ten minutes');
    await exec(
      binary('ffmpeg'),
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        ...inputOptions,
        '-i',
        input,
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        '-sn',
        '-dn',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-threads',
        '2',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-metadata',
        'encoder=',
        '-metadata:s',
        'encoder=',
        '-movflags',
        '+faststart',
        '-fs',
        String(HALF_VIDEO_LIMIT + 1),
        '-y',
        output,
      ],
      { timeout: 90_000, maxBuffer: 65536 },
    );
    const size = (await stat(output)).size;
    if (!size || size > HALF_VIDEO_LIMIT) throw new BadRequestException('Sanitized video exceeds the 100 MB limit');
    // -fs is a disk guard, never permission to return a truncated video.
    const verified = await exec(binary('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', output], {
      timeout: 15_000,
      maxBuffer: 65536,
    });
    const result = JSON.parse(verified.stdout) as { format?: { duration?: string }; streams?: { codec_type?: string }[] };
    if (
      Math.abs(Number(result.format?.duration) - duration) > 0.25 ||
      !Number.isFinite(Number(result.format?.duration)) ||
      result.streams?.filter((stream) => stream.codec_type === 'video').length !== 1 ||
      result.streams?.filter((stream) => stream.codec_type === 'audio').length !== audio.length ||
      result.streams?.some((stream) => !['video', 'audio'].includes(stream.codec_type ?? ''))
    )
      throw new BadRequestException('Video privacy processing could not preserve all approved audio and video');
    return await readFile(output);
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT')
      throw new IntegrationNotConfiguredException('property_video', 'Video privacy processing requires server FFmpeg and FFprobe configuration.');
    // Never expose subprocess stderr, uploaded metadata, temporary paths or configured binary arguments.
    throw new BadRequestException('Video privacy processing failed. The original video was preserved.');
  } finally {
    if (work) await rm(work, { recursive: true, force: true });
    active--;
  }
}
