import { BadRequestException } from '@nestjs/common';
import { SettingsService } from './settings.service';

describe('Stripe test credentials storage boundary', () => {
  let db: any, crypto: any, settings: SettingsService;
  let stored: any;
  beforeEach(() => {
    stored = null;
    db = {
      systemSetting: {
        findUnique: jest.fn(async () => stored),
        upsert: jest.fn(async (arg) => {
          stored = { value: arg.create.value };
          return stored;
        }),
      },
      orgSetting: { upsert: jest.fn() },
    };
    crypto = { encrypt: jest.fn((s) => `encrypted:${s}`), decrypt: jest.fn((s) => s.slice('encrypted:'.length)) };
    settings = new SettingsService(db, crypto);
  });
  it.each(['sk_live_forbidden_key', 'pk_test_not_secret', 'not_a_key'])('does not save unsupported secret %s', async (secretKey) => {
    await expect(settings.save('stripe_test', { fields: { secretKey, webhookSecret: 'whsec_isolated_endpoint' } }, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(db.systemSetting.upsert).not.toHaveBeenCalled();
    expect(crypto.encrypt).not.toHaveBeenCalled();
  });
  it('rejects invalid webhook secrets before persisting any field', async () => {
    await expect(settings.save('stripe_test', { fields: { secretKey: 'sk_test_isolated_key', webhookSecret: 'wrong' } }, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(db.systemSetting.upsert).not.toHaveBeenCalled();
  });
  it('encrypts both secrets and returns masked values only', async () => {
    const result = await settings.save('stripe_test', { fields: { secretKey: 'sk_test_isolated_key', webhookSecret: 'whsec_isolated_endpoint' } }, {});
    expect(stored.value.fields.secretKey).toEqual({ enc: 'encrypted:sk_test_isolated_key' });
    expect(stored.value.fields.webhookSecret).toEqual({ enc: 'encrypted:whsec_isolated_endpoint' });
    expect(result.fields).toEqual({ secretKey: '••••••••_key', webhookSecret: '••••••••oint' });
    expect(JSON.stringify(result)).not.toContain('sk_test_isolated_key');
  });
  it('preserves masked existing credentials without validating the mask as a key', async () => {
    stored = {
      value: { enabled: true, fields: { secretKey: { enc: 'encrypted:sk_test_isolated_key' }, webhookSecret: { enc: 'encrypted:whsec_isolated_endpoint' } } },
    };
    await expect(settings.save('stripe_test', { fields: { secretKey: '••••••••_key', webhookSecret: '••••••••oint' } }, {})).resolves.toMatchObject({
      configured: true,
    });
    expect(crypto.encrypt).not.toHaveBeenCalled();
  });
  it('does not allow a firm scope to replace platform Stripe credentials', async () => {
    await expect(
      settings.save('stripe_test', { fields: { secretKey: 'sk_test_isolated_key', webhookSecret: 'whsec_isolated_endpoint' } }, { orgId: 'foreign-firm' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.systemSetting.upsert).not.toHaveBeenCalled();
    expect(db.orgSetting.upsert).not.toHaveBeenCalled();
  });
});
