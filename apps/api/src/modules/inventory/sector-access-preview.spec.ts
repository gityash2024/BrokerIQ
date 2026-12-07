import { signSectorPreview, verifySectorPreview, type SectorPreviewContext } from './sector-access-preview';

describe('Server-bound sector review', () => {
  const secret = 'isolated-unit-test-preview-key';
  const now = new Date('2026-12-07T10:00:00.000Z');
  const context: SectorPreviewContext = {
    organizationId: 'org',
    actorId: 'admin',
    sector: 'sector 46',
    scope: 'SURVEY_PENDING',
    selectionVersion: 'a'.repeat(64),
    requestId: '11b29f52-163a-4436-a421-e12237423af8',
    durationHours: 12,
  };
  it('keeps the displayed expiry fixed when confirmation takes time', () => {
    const preview = signSectorPreview(context, secret, now);
    expect(verifySectorPreview(preview.previewToken, context, secret, new Date(now.getTime() + 240000)).toISOString()).toBe(preview.expiresAt);
    expect(Date.parse(preview.expiresAt) - Date.parse(preview.serverTime)).toBe(12 * 3600000);
  });
  it.each(['organizationId', 'actorId', 'sector', 'scope', 'selectionVersion', 'requestId', 'durationHours'])('rejects a changed %s', (key) => {
    const preview = signSectorPreview(context, secret, now);
    expect(() => verifySectorPreview(preview.previewToken, { ...context, [key]: 'changed' } as SectorPreviewContext, secret, now)).toThrow();
  });
  it('rejects altered, foreign-signed or expired confirmations', () => {
    const preview = signSectorPreview(context, secret, now);
    const [body, signature] = preview.previewToken.split('.');
    const altered = Buffer.from(
      JSON.stringify({ ...context, durationHours: 168, issuedAt: now.toISOString(), expiresAt: '2026-12-14T10:00:00.000Z' }),
    ).toString('base64url');
    for (const token of [altered + '.' + signature, body + '.invalid', body + '.' + signature + '.extra', 'invalid'])
      expect(() => verifySectorPreview(token, context, secret, now)).toThrow();
    expect(() => verifySectorPreview(preview.previewToken, context, 'other-key', now)).toThrow();
    expect(() => verifySectorPreview(preview.previewToken, context, secret, new Date(now.getTime() + 300001))).toThrow('expired');
  });
});
