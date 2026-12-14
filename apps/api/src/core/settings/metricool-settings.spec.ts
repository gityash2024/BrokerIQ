import { SettingsService } from './settings.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CryptoService } from './crypto.service';

describe('Firm-owned Metricool identity', () => {
  it('never inherits platform credentials or accepts a missing firm scope', async () => {
    const db = {
      systemSetting: { findUnique: jest.fn().mockResolvedValue({ value: { enabled: true, fields: { apiToken: { enc: 'platform' }, userId: '999' } } }) },
      orgSetting: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const crypto = { decrypt: jest.fn() };
    const settings = new SettingsService(db as unknown as PrismaService, crypto as unknown as CryptoService);
    await expect(settings.resolve('metricool')).resolves.toBeNull();
    await expect(settings.resolve('metricool', 'firm-a')).resolves.toBeNull();
    expect(db.systemSetting.findUnique).not.toHaveBeenCalled();
    expect(crypto.decrypt).not.toHaveBeenCalled();
  });

  it('uses only the current firm encrypted token and stops when that connection is disabled', async () => {
    const stored = { value: { enabled: true, fields: { apiToken: { enc: 'firm-token' }, userId: '123' } } };
    const findUnique = jest.fn().mockResolvedValue(stored);
    const system = jest.fn();
    const settings = new SettingsService(
      { orgSetting: { findUnique }, systemSetting: { findUnique: system } } as unknown as PrismaService,
      {
        decrypt: jest.fn().mockReturnValue('private-isolated-token'),
      } as unknown as CryptoService,
    );
    await expect(settings.resolve('metricool', 'firm-a')).resolves.toEqual({ apiToken: 'private-isolated-token', userId: '123' });
    expect(findUnique).toHaveBeenCalledWith({ where: { organizationId_key: { organizationId: 'firm-a', key: 'integration.metricool' } } });
    expect(system).not.toHaveBeenCalled();
    stored.value.enabled = false;
    await expect(settings.resolve('metricool', 'firm-a')).resolves.toBeNull();
  });
});
