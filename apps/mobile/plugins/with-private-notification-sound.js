/** User-selected third-party asset is a private build input, never a public source asset. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const HASH = '708f4b07d687e997956e1f970d97a51b4dda7b5de3e4d01a96c4dd4af80fb8e5';
const NAME = 'brokeriq_property_access.wav';
function prepareSound(source, required = false) {
  if (!source) {
    if (required) throw new Error('BROKERIQ_CRITICAL_SOUND_FILE is required for the reviewed release; no substitute sound is allowed');
    return null;
  }
  const body = fs.readFileSync(source);
  if (crypto.createHash('sha256').update(body).digest('hex') !== HASH) throw new Error('Selected notification sound checksum differs');
  const folder = path.join(os.tmpdir(), 'brokeriq-selected-notification-' + HASH.slice(0, 16));
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const target = path.join(folder, NAME);
  fs.writeFileSync(target, body, { mode: 0o600 });
  return target;
}
module.exports = function withPrivateNotificationSound(config, options = {}) {
  const sound = prepareSound(
    process.env.BROKERIQ_CRITICAL_SOUND_FILE,
    Boolean(process.env.BROKERIQ_RELEASE_EXPECTED_COMMIT || process.env.BROKERIQ_RELEASE_COMMIT),
  );
  config.extra = { ...config.extra, propertyAccessSoundBundled: Boolean(sound) };
  const imported = require('expo-notifications/app.plugin');
  const withNotifications = imported.default ?? imported;
  return withNotifications(config, { ...options, ...(sound ? { sounds: [sound] } : {}) });
};
module.exports.prepareSound = prepareSound;
module.exports.HASH = HASH;
module.exports.NAME = NAME;
