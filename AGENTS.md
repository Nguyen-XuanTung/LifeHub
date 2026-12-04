# LifeHub Engineering Standards

## Architecture Boundaries

- `src/shared/domain`: Pure TypeScript domain models, validation, recurrence math, focus timer calculation, analytics aggregation, and ICS helpers. Zero dependencies on React, DOM, HTTP, or Cloudflare runtime APIs.
- `src/worker/infrastructure`: Web Crypto RFC 8291/8292 Web Push, Google OIDC JWKS verification, SSRF-safe HTTP fetch, and D1 SQLite helpers.
- `src/worker/application`: Use-case orchestration (scheduler dispatch, sync conflict resolution, backup/restore).
- `src/worker/routes`: HTTP route handlers and request/response Zod validation.
- `src/client`: React UI, Dexie offline cache/outbox, and Service Worker (`src/client/sw.ts`).

## Quality Rules

- TypeScript strict mode (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`).
- Parameterized SQL queries only. Never concatenate user input into SQL.
- Never log secrets, session tokens, VAPID private keys, or push subscription keys.
- Never embed external websites in iframes as the primary launcher.
- All UI copy and documentation must use natural Vietnamese (sentence case, no em/en dashes, no decorative emojis).
