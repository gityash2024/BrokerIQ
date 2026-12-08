import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { summarizeCrmSamples, writeCrmLoadCheckpoint } from './crm-load-metrics';

describe('CRM load metrics reporter recovery', () => {
  it('reports more samples than the engine argument limit without mutating raw measurements', () => {
    const values = Array.from({ length: 500_001 }, (_, index) => 500_001 - index);
    expect(summarizeCrmSamples(values)).toEqual({ requests: 500_001, p50Ms: 250_001, p95Ms: 475_001, maxMs: 500_001 });
    expect(values[0]).toBe(500_001);
    expect(values.at(-1)).toBe(1);
    expect(summarizeCrmSamples([])).toEqual({ requests: 0, p50Ms: null, p95Ms: null, maxMs: null });
  });

  it('preserves recoverable private raw samples and replaces only complete checkpoints', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'brokeriq-crm-metrics-test-'));
    const path = join(directory, 'checkpoint.json');
    try {
      const running = { state: 'RUNNING', rawSamples: { list: [12, 18, 31] }, failures: { list: 0 } };
      await writeCrmLoadCheckpoint(path, running);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(running);
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      await expect(writeCrmLoadCheckpoint(path, circular)).rejects.toThrow();
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(running);
      const completed = { ...running, state: 'COMPLETED', rawSamples: { list: [12, 18, 31, 22] } };
      await writeCrmLoadCheckpoint(path, completed);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(completed);
      expect(await readdir(directory)).toEqual(['checkpoint.json']);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
