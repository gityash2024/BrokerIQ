import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Never spread request samples into a function call: a two-hour run exceeds V8's argument limit. */
export function summarizeCrmSamples(values: readonly number[]) {
  if (!values.length) return { requests: 0, p50Ms: null, p95Ms: null, maxMs: null };
  let maxMs = values[0];
  for (const value of values) if (value > maxMs) maxMs = value;
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
  return { requests: values.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs };
}

/** Atomic, private snapshot. A failed replacement leaves the last complete checkpoint readable. */
export async function writeCrmLoadCheckpoint(path: string, checkpoint: unknown) {
  const json = JSON.stringify(checkpoint) + '\n';
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  let file: Awaited<ReturnType<typeof open>> | undefined;
  try {
    file = await open(temporary, 'wx', 0o600);
    await file.writeFile(json);
    await file.sync();
    await file.close();
    file = undefined;
    await rename(temporary, path);
  } finally {
    await file?.close();
    await unlink(temporary).catch(() => undefined);
  }
}
