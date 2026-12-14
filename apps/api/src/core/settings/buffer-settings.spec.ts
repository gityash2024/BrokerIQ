import { SettingsService } from './settings.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CryptoService } from './crypto.service';
describe('Managed Buffer firm identity', () => {
  function subject(value: unknown) {
    const platform = jest.fn();
    const find = jest.fn().mockResolvedValue(value);
    const decrypt = jest
      .fn()
      .mockReturnValue(
        JSON.stringify({ enabled: true, organizationId: 'firm-buffer-org', accessToken: 'never-return-this', refreshToken: 'never-return-refresh' }),
      );
    return {
      settings: new SettingsService(
        { orgSetting: { findUnique: find }, systemSetting: { findUnique: platform } } as unknown as PrismaService,
        { decrypt } as unknown as CryptoService,
      ),
      platform,
      find,
      decrypt,
    };
  }
  it('never inherits a platform publishing identity without a firm', async () => {
    const x = subject(null);
    expect(await x.settings.resolve('buffer')).toBeNull();
    expect(x.platform).not.toHaveBeenCalled();
    expect(x.find).not.toHaveBeenCalled();
  });
  it('returns connection metadata without either OAuth token', async () => {
    const x = subject({ value: { enc: 'encrypted-connection' } });
    const data = await x.settings.resolve('buffer', 'firm-id');
    expect(data).toEqual({ organizationId: 'firm-buffer-org' });
    expect(x.find).toHaveBeenCalledWith({ where: { organizationId_key: { organizationId: 'firm-id', key: 'social.buffer.connection' } } });
    expect(x.platform).not.toHaveBeenCalled();
  });
  it('disabled, incomplete or invalid connections remain unconfigured', async () => {
    for (const value of [
      { enabled: false, organizationId: 'other' },
      { enabled: true, organizationId: null },
    ]) {
      const x = subject({ value: { enc: 'encrypted' } });
      x.decrypt.mockReturnValue(JSON.stringify(value));
      expect(await x.settings.resolve('buffer', 'firm-id')).toBeNull();
    }
    const x = subject({ value: { enc: 'broken' } });
    x.decrypt.mockImplementation(() => {
      throw Error('Invalid encrypted payload');
    });
    expect(await x.settings.resolve('buffer', 'firm-id')).toBeNull();
  });
  it('generic credential forms cannot replace or disconnect OAuth authority', async () => {
    const x = subject(null);
    await expect(x.settings.save('buffer', { fields: {} }, { orgId: 'firm' })).rejects.toThrow(/Social publishing/);
    await expect(x.settings.remove('buffer', 'firm')).rejects.toThrow(/Social publishing/);
    expect(x.find).not.toHaveBeenCalled();
  });
});
