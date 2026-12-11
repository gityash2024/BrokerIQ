const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { prepareSound, NAME, HASH } = require('../../../plugins/with-private-notification-sound');
it('requires the reviewed private sound for a release and never substitutes a repository fixture', () => {
  expect(prepareSound(undefined, false)).toBeNull();
  expect(() => prepareSound(undefined, true)).toThrow('BROKERIQ_CRITICAL_SOUND_FILE');
  expect(NAME).toBe('brokeriq_property_access.wav');
  expect(HASH).toBe('708f4b07d687e997956e1f970d97a51b4dda7b5de3e4d01a96c4dd4af80fb8e5');
});
it('rejects modified or unrelated private sound bytes before bundling', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brokeriq-sound-test-'));
  try {
    const file = join(dir, 'changed.wav');
    writeFileSync(file, 'RIFF-isolated-invalid-source');
    expect(() => prepareSound(file, true)).toThrow('checksum differs');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
