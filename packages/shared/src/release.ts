import { z } from 'zod';
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const timestamp = z.string().datetime();
const identity = z.object({ version: z.string().regex(/^\d+\.\d+\.\d+$/), commit, builtAt: timestamp, publishedAt: timestamp });
export const moduleReleaseSchema = z
  .object({
    moduleKey: z.string().regex(/^[a-z][a-z0-9_]{0,60}$/),
    title: z.string().trim().min(2).max(100),
    changes: z.array(z.string().trim().min(2).max(240)).min(1).max(6),
    approvedAt: timestamp,
    web: identity.optional(),
    android: identity.extend({ versionCode: z.number().int().positive() }).optional(),
  })
  .refine((entry) => !!entry.web || !!entry.android, 'A module update needs a verified released platform');
export type ModuleRelease = z.infer<typeof moduleReleaseSchema>;
export const releaseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  environment: z.enum(['staging', 'production']),
  portals: identity,
  android: identity.extend({
    versionCode: z.number().int().positive(),
    url: z.string().regex(/^\/downloads\/[A-Za-z0-9._-]+\.apk$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    bytes: z.number().int().positive(),
    certificateSha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  moduleUpdates: z.array(moduleReleaseSchema).max(64).optional(),
  screenshots: z
    .array(
      z.object({
        src: z.string().regex(/^\/product\/[A-Za-z0-9._-]+\.(?:png|webp|jpg)$/),
        description: z.string().max(300),
        versionCode: z.number().int().positive(),
        commit: commit.nullable(),
        capturedAt: timestamp,
      }),
    )
    .max(12),
});
export type ReleaseManifest = z.infer<typeof releaseManifestSchema>;
