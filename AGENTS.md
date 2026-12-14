# BrokerIQ — Codex instructions

## भाषा (permanent)
- User को **हमेशा हिंदी में जवाब देना है** (Devanagari; technical शब्द English में रह सकते हैं)।

## Repo map
- `apps/api` — NestJS 11 + Prisma 6 + PostgreSQL. Global prefix `/api`. All routes are JWT-protected unless marked `@Public()`.
- `apps/web` — Next.js (App Router): public marketplace site, `/account` (user), `/broker` (broker CRM), `/admin` (super admin).
- `apps/mobile` — Expo (expo-router) app with User mode and Broker mode.
- `packages/shared` — Zod schemas, enums, API types, integration registry (credential fields + how-to steps), error codes. Build it before API (`pnpm --filter @brokeriq/shared build`).

## Rules
- No mock / demo data anywhere. Only real master data (Gurgaon localities, taxonomies, plans) is seeded.
- Credentials never go in code: they live in Super Admin → Settings (encrypted `SystemSetting`) or broker-level `OrgSetting`, resolved via `ConfigResolver` (org → platform → env).
- When a required integration is missing, throw `IntegrationNotConfiguredException`; clients render the `INTEGRATION_NOT_CONFIGURED` error with a link to the settings page.
- Commit and push after completing each module.

## Commands
- `pnpm install` · `pnpm -r typecheck` · `pnpm --filter @brokeriq/api test:e2e` (needs `DATABASE_URL`)
- API dev: `pnpm --filter @brokeriq/api dev` · Web dev: `pnpm --filter @brokeriq/web dev` · Mobile: `pnpm --filter @brokeriq/mobile start`

## BrokerIQ server housekeeping (user-confirmed)

At each release/build checkpoint, inspect BrokerIQ server disk usage and clean confirmed-unused BrokerIQ generated builds/caches and exact duplicate historical APK copies. Before removal, check the current release, at least the two most recent accepted rollback releases, PM2 processes, other running processes/open files and configured serving paths. Protect every referenced path. Preserve source/history needed for rebuilding, published downloads, backups/restore chains, application data, private media/KYC, secrets, shared runtime/SDKs and dependency stores. Original cutover rollback state remains protected. Limit mutations to BrokerIQ-owned paths and record the plan, measured free space and before/after process identities; never restart or clean unrelated services. Confirm public health/download availability after cleanup. These routine scoped cleanups are authorized by the user; no repeated permission question is required.
