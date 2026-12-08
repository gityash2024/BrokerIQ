import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from '../../config/env';

let converting = 0;

/** Compatibility only: bounded private scratch input supports seekable MP4; never a remote URL. */
export async function compatibleInboxPlayback(contentType: string, body: Buffer): Promise<{ contentType: string; body: Buffer }> {
  const audio = contentType.startsWith('audio/');
  const video = contentType.startsWith('video/');
  if (!audio && !video) throw new BadRequestException('Playback conversion requires an audio or video attachment');
  if (body.length > 32 * 1024 * 1024) throw new BadRequestException('Attachment is too large for compatibility playback. Save the original instead.');
  if (converting >= 1) throw new ServiceUnavailableException('Attachment player is busy. Please retry.');
  converting++;
  let scratch: string | undefined;
  try {
    scratch = await mkdtemp(join(tmpdir(), 'brokeriq-inbox-playback-'));
    await chmod(scratch, 0o700);
    const input = join(scratch, 'source');
    await writeFile(input, body, { mode: 0o600 });
    const scoped = '/opt/brokeriq/runtime/property-video/bin/ffmpeg';
    const binary = env().PROPERTY_VIDEO_FFMPEG ?? (existsSync(scoped) ? scoped : 'ffmpeg');
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-threads',
      '1',
      '-filter_threads',
      '1',
      '-filter_complex_threads',
      '1',
      '-protocol_whitelist',
      'file,pipe',
      '-format_whitelist',
      'mov,matroska,webm,avi,ogg,wav,mp3,aac,amr,flac',
      '-i',
      input,
      '-map_metadata',
      '-1',
      '-sn',
      '-dn',
      '-threads',
      '1',
    ];
    if (audio) args.push('-vn', '-map', '0:a:0', '-c:a', 'libmp3lame', '-b:a', '96k', '-f', 'mp3', 'pipe:1');
    else {
      args.push('-map', '0:v:0', '-map', '0:a:0?', '-vf', "scale='min(1280,iw)':-2");
      // The isolated server toolchain uses OpenH264; developer toolchains supply x264.
      if (binary === scoped) args.push('-c:v', 'libopenh264', '-b:v', '1500k');
      else args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26');
      args.push('-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1');
    }
    const output = await new Promise<Buffer>((resolve, reject) => {
      const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      let total = 0,
        settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) {
          child.kill('SIGKILL');
          reject(error);
        } else resolve(Buffer.concat(chunks));
      };
      const timer = setTimeout(() => finish(new ServiceUnavailableException('Attachment playback timed out. Retry or save the original.')), 45000);
      child.on('error', () => finish(new ServiceUnavailableException('Attachment compatibility player is unavailable.')));
      child.stdout.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > 64 * 1024 * 1024) finish(new BadRequestException('Playback preview is too large. Save the original instead.'));
        else chunks.push(chunk);
      });
      child.stderr.resume(); // Decoder errors can include private metadata. Never log them.
      child.on('close', (code) =>
        finish(code === 0 && total > 0 ? undefined : new BadRequestException('Attachment could not be played. Retry or save the original.')),
      );
    });
    return { contentType: audio ? 'audio/mpeg' : 'video/mp4', body: output };
  } finally {
    try {
      if (scratch) await rm(scratch, { recursive: true, force: true });
    } finally {
      converting--;
    }
  }
}
