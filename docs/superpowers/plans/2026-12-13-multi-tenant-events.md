# Multi-tenant Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the single-event Sargamela site into a multi-event site where every event is a tenant, old events stay untouched, new events are cloned, and the site/live screen show the active event (or a subdomain's event).

**Architecture:** `@payloadcms/plugin-multi-tenant` with an `events` tenant collection scopes participants, categories, items, pages and two new one-per-event collections (`eventSettings`, `eventSeo`) that replace the `settings`/`seo` globals. Every server read goes through one resolver, `getCurrentEvent`, and filters by event explicitly (Local API bypasses the plugin's access filtering). Schema changes move from dev push to real Payload migrations that run on server start.

**Tech Stack:** Payload 3.96.0, `@payloadcms/db-postgres`, Next.js 16.5, React 19.3, Node 24.24, TypeScript, vitest (int), Playwright (e2e), pnpm 10.

**Spec:** `docs/superpowers/specs/2026-12-13-multi-tenant-events-design.md`

## Global Constraints

- Plugin package `@payloadcms/plugin-multi-tenant` pinned to `3.96.0` (same exact version as every other `@payloadcms/*` package).
- Tenant collection slug `events`; tenant field name = plugin default `tenant` (stored as `tenant_id`).
- Tenant-scoped: `participants`, `competitionCategories`, `competitionItems`, `pages`, `eventSettings` (`isGlobal: true`), `eventSeo` (`isGlobal: true`). Shared: `users`, `media`, forms, redirects.
- All admins can access all events (`userHasAccessToAllTenants: () => true` for any logged-in user).
- At most one event has `isActive = true`.
- Server-side `payload.find` / `findByID` / `count` on a tenant-scoped collection **must** include `tenant: { equals: eventId }` in `where` (or fetch by an ID already known to belong to the event).
- Nested Local API calls in hooks/endpoints pass `req`.
- First event (created by the Task 15 import): name `Sargamela 2026-27`, slug `sargamela-2026-27`, `isActive: true`, `locked: false`, no domains.
- IDs: Postgres adapter `idType: 'uuid'` (from Task V1). No numeric-ID assumptions.
- Migrations: none until Task 15, which generates a single `initial` migration from the final config; until then int tests use schema push into `sargamela_test`. Prod data reaches the new schema only via the Task 15 import script; prod's database is never modified. Dev push must never target prod.
- Run `pnpm generate:types` after every schema change and `pnpm generate:importmap` after adding admin components; `npx tsc --noEmit` must pass at the end of every task.
- Use `npx pnpm@10` for every pnpm command (engines rejects pnpm 11).

## Review Focus

1. Host header variants (`Sargamela.Elabins.com:443`, trailing dot, `www.` prefix) must resolve the same as the plain lowercase host. Test in Task 6 (`matchEventByHost normalizes host`).
2. Two events with identical participant/category names: every `/api/fest/*` response and every points utility returns only the resolved event's data. Test in Task 7 (`fest endpoints never mix events`).
3. A clone that fails halfway leaves no new event and no orphan docs. Test in Task 11 (`clone rolls back on failure`).
4. Locked event rejects bulk operations too (`update`/`delete` with `where`), not just single-doc edits. Test in Task 10 (`locked event rejects bulk update`).
5. An anonymous visitor sending the preview cookie still gets the active event. Test in Task 6 (`preview cookie ignored without admin`).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/collections/Events/index.ts` | `events` tenant collection (name, slug, domains, isActive, locked) |
| `src/collections/Events/hooks/ensureSingleActive.ts` | afterChange: clear `isActive` on other events |
| `src/collections/Events/endpoints/clone.ts` | `POST /api/events/:id/clone` |
| `src/collections/Events/cloneEvent.ts` | `cloneEvent()` core, transaction-agnostic (takes `req`) |
| `src/collections/Fest/EventSettings.ts` | one-per-event settings collection |
| `src/collections/EventSeo.ts` | one-per-event SEO collection |
| `src/globals/settingsFields.ts`, `src/globals/seoFields.ts` | field arrays shared by old globals (transition) and new collections |
| `src/plugins/plugin-multi-tenant.ts` | plugin config |
| `src/hooks/rejectIfEventLocked.ts` | beforeChange/beforeDelete guard for locked events |
| `src/utilities/events/matchEventByHost.ts` | pure host → event matching |
| `src/utilities/events/getCurrentEvent.ts` | request → event resolver (preview, host, active) |
| `src/utilities/events/getEventSettings.ts` | `getEventSettings`, `getEventSeo` (cached per event) |
| `src/app/(frontend)/next/preview-event/route.ts` | admin-only preview cookie set/clear |
| `src/components/Admin/CloneEventButton.tsx` | clone UI on the event edit view |
| `src/migrations/*` | baseline, tenancy, drop-legacy-globals migrations |
| `tests/int/helpers/events.ts` | test fixtures: create event with categories/items/participants |
| `docs/deploy.md` | deploy, migration, backup, nginx/TLS runbook |

---

## Phase 1 — Tenancy and migrations

### Task 1: Isolated test database

**Files:**
- Modify: `vitest.setup.ts`
- Create: `tests/int/helpers/events.ts` (empty export for now is fine; filled in Task 3)
- Modify: `README.md` (testing section)

**Interfaces:**
- Produces: int tests run against `TEST_DATABASE_URL` (`postgresql://postgres:password@127.0.0.1:5432/sargamela_test`), never `sargamela_v2`.

- [ ] **Step 1:** In `vitest.setup.ts`, after `dotenv/config`, set `process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:password@127.0.0.1:5432/sargamela_test'`. Throw if the resulting URL ends in `/sargamela_v2` or `/sargamela`.
- [ ] **Step 2:** Create the DB: `~/.docker/bin/docker exec database-database-1 createdb -U postgres sargamela_test`.
- [ ] **Step 3:** Run `npx pnpm@10 test:int`. Expected: `api.int.spec.ts` passes (schema is pushed into `sargamela_test` on init).
- [ ] **Step 4:** Document the test DB in README. Commit: `test: run int tests against isolated sargamela_test db`.

### Task 2: Migration baseline *(done; superseded by Task 15 — its migration is deleted in Task V1)*

**Files:**
- Modify: `src/payload.config.ts` (db adapter)
- Create: `src/migrations/<timestamp>_baseline.ts`, `src/migrations/index.ts` (generated)
- Create: `docs/deploy.md`

**Interfaces:**
- Produces: `migrations` export from `src/migrations/index.ts`; adapter configured with `prodMigrations: migrations`.

- [ ] **Step 1:** With the schema unchanged from `main`, run `npx pnpm@10 payload migrate:create baseline` against a **fresh empty DB** (`createdb sargamela_baseline`, point `DATABASE_URL` at it for this command only). Expected: one migration with full `CREATE TABLE` SQL.
- [ ] **Step 2:** Verify it reproduces prod: run `payload migrate` on `sargamela_baseline`, then `pg_dump --schema-only` both `sargamela_baseline` and `sargamela_v2` and `diff` them. Expected: no table/column/index differences (ignore `payload_migrations` rows).
- [ ] **Step 3:** In `postgresAdapter({...})` add `prodMigrations: migrations` (import from `./migrations`).
- [ ] **Step 4:** Write `docs/deploy.md` "Adopting migrations on prod": back up with `pg_dump -Fc`; run `DELETE FROM payload_migrations WHERE name = 'dev'; INSERT INTO payload_migrations (name, batch, created_at, updated_at) VALUES ('<baseline name>', 1, now(), now());`; never run `next dev` against prod. Rehearse the two SQL lines on `sargamela_v2`, start `next build && next start` locally with `NODE_ENV=production`, and confirm the server boots without running the baseline. Then reset `sargamela_v2` from the dump.
- [ ] **Step 5:** `npx tsc --noEmit`. Commit: `chore: add migration baseline and run migrations on start`.

### Task 3: Plugin, `events`, `eventSettings`, `eventSeo`

**Files:**
- Create: `src/plugins/plugin-multi-tenant.ts`, `src/collections/Events/index.ts`, `src/collections/Events/hooks/ensureSingleActive.ts`, `src/collections/Fest/EventSettings.ts`, `src/collections/EventSeo.ts`, `src/globals/settingsFields.ts`, `src/globals/seoFields.ts`
- Modify: `src/globals/Settings.ts`, `src/globals/SEO.ts` (use the shared field arrays; admin label suffix " (legacy)"), `src/collections/index.ts`, `src/plugins/index.ts`, `package.json`
- Modify: `tests/int/helpers/events.ts`
- Test: `tests/int/events.int.spec.ts`

**Interfaces:**
- Produces: collections `events`, `eventSettings`, `eventSeo`; `tenant` field on the six scoped collections; `createTestEvent(payload, { slug, isActive?, locked?, domains? }): Promise<Event>` and `seedEventData(payload, eventId, { participants: string[], categories: string[], items: { title, category, type }[] })` in the helper.

- [ ] **Step 1: Failing tests** in `tests/int/events.int.spec.ts`:
  - `only one event stays active`: create A active, create B active → re-read A, `expect(a.isActive).toBe(false)`, `expect(b.isActive).toBe(true)`.
  - `eventSettings is one per event`: creating a second `eventSettings` for the same event throws.
  - `scoped collections require a tenant`: `payload.create({ collection: 'participants', data: { name: 'X' } })` without `tenant` rejects.
- [ ] **Step 2:** Run `npx pnpm@10 test:int`. Expected: FAIL (collections don't exist).
- [ ] **Step 3:** Install `@payloadcms/plugin-multi-tenant@3.69.0`. Configure `multiTenantPlugin({ tenantsSlug: 'events', collections: { participants: {}, competitionCategories: {}, competitionItems: {}, pages: {}, eventSettings: { isGlobal: true }, eventSeo: { isGlobal: true } }, userHasAccessToAllTenants: (user) => Boolean(user), tenantsArrayField: { includeDefaultField: false } })`. Check option names against the installed package's types and adjust if 3.69 differs.
- [ ] **Step 4:** `events` fields: `name` text required; `slug` text unique required indexed; `domains` array of `{ domain: text, required }` (lowercase on beforeValidate; unique across events, validated in a `beforeValidate` hook via `payload.find` with `req`); `isActive` checkbox; `locked` checkbox. `ensureSingleActive` afterChange: if `doc.isActive` and `!context.skipEnsureSingleActive`, `payload.update({ collection: 'events', where: { and: [{ id: { not_equals: doc.id } }, { isActive: { equals: true } }] }, data: { isActive: false }, context: { skipEnsureSingleActive: true }, req })`. Access: authenticated for create/update/delete, read for anyone (resolver needs it).
- [ ] **Step 5:** Move Settings/SEO field arrays into `settingsFields.ts` / `seoFields.ts`; both the legacy globals and the new collections use them. `eventSettings` `admin.group: 'Event'`, `useAsTitle` = `festName`.
- [ ] **Step 6:** `npx pnpm@10 generate:types && npx pnpm@10 generate:importmap && npx tsc --noEmit`, then `npx pnpm@10 test:int`. Expected: PASS.
- [ ] **Step 7:** Commit: `feat: add events tenant collection with per-event settings and seo`.

### Task 4: Tenancy migration with data move *(done; superseded by Task 15 — migration deleted in Task V1, its SQL copy logic and rehearsal lessons reused by the import script)*

**Files:**
- Create: `src/migrations/<timestamp>_tenancy.ts`
- Modify: `docs/deploy.md`

**Interfaces:**
- Consumes: Task 3 schema.
- Produces: on any DB at baseline, after `migrate`: one event `sargamela-2026-27` (active), every participant/category/item/page has `tenant_id` = that event, one `eventSettings` and one `eventSeo` doc whose data equals the legacy globals.

- [ ] **Step 1:** `npx pnpm@10 payload migrate:create tenancy` against a DB at baseline.
- [ ] **Step 2:** Edit `up` so the generated SQL adds every `tenant_id` column **nullable**. Then insert the event row, `UPDATE <table> SET tenant_id = <eventId>` for participants, competition_categories, competition_items, pages (and their `_v` version tables if present), then `ALTER ... SET NOT NULL` where the plugin made the field required.
- [ ] **Step 3:** In the same `up`, after the SQL, copy the globals with the Local API: `payload.findGlobal({ slug: 'settings', depth: 0, req })` → strip `id`, `updatedAt`, `createdAt`, nested array `id`s → `payload.create({ collection: 'eventSettings', data: { ...data, tenant: eventId }, req })`; same for `seo` → `eventSeo`. Write `down` to drop the new tables/columns (data copy is lossless because the legacy globals remain until Task 9).
- [ ] **Step 4:** Rehearse: restore the prod dump into `sargamela_rehearsal`, apply the Task 2 SQL, run `payload migrate`. Verify: `SELECT count(*) FROM participants WHERE tenant_id IS NULL` = 0 for each scoped table; row counts unchanged (62 tables baseline; 68 items, 6 participants, 5 categories); `eventSettings` fest name = `Sargamela 2026-27`, grade system has 3 rows (A 5/5, B 3/3, C 1/1), points 10/5, 6/3, 2/1.
- [ ] **Step 5:** Add the rehearsal checklist and the freeze/backup step to `docs/deploy.md`. Commit: `feat: migrate existing data into first event`.

## Upgrade — Payload 3.96, Next 16 and dependencies (inserted after Task 4 at the owner's request)

Owner decisions (2026-12-13): upgrade all packages to latest after Task 4; use the public npm registry for this project; Node must not change for other projects (nvm default stays 24.13.0).

**Upgrade constraints:**
- Node `24.24.0` for this project only: commit `.nvmrc` with `24.24.0`; run every command with `PATH=$HOME/.nvm/versions/node/v24.24.0/bin:$PATH`. Never run `nvm alias default`.
- Registry: project `.npmrc` gets `registry=https://registry.npmjs.org/`; the lockfile must resolve from it.
- Targets: `payload` and every `@payloadcms/*` → `3.96.0` (exact, all equal); `next` → `16.5.1`; `react`, `react-dom` → `19.3.1`; `typescript` → `6.0.3` (not 7: `eslint-config-next` requires `<6.1`); `graphql` stays `^16` (Payload peer); `@types/node` → latest `24.x` (matches runtime); everything else → latest.
- Update the plan's Global Constraints pin (`3.69.0` → `3.96.0`) in U1.

### Task U1: Node, Payload, Next, React

**Files:** `.nvmrc`, `.npmrc`, `package.json`, `pnpm-lock.yaml`, `src/migrations/*` (new migration if the schema changed), `src/app/(payload)/admin/importMap.js`, `src/payload-types.ts`, `docs/deploy.md`, any code Next 16 / Payload 3.96 breaks.

- [ ] **Step 1:** Add `.nvmrc`, `.npmrc` registry line; `package.json` `engines.node` = `>=24.22.3`.
- [ ] **Step 2:** Bump `payload`, all `@payloadcms/*` (incl. plugin-multi-tenant), `next`, `eslint-config-next` (16.5.1), `react`, `react-dom`, `@types/react`, `@types/react-dom`; `npx pnpm@10 install`.
- [ ] **Step 3:** Fix Next 16 / Payload breaking changes (read both changelogs/migration guides for the versions crossed; e.g. `next lint` removal is U2's job — leave lint scripts). `generate:types`, `generate:importmap`, `npx tsc --noEmit`.
- [ ] **Step 4:** `payload migrate:create payload_3_96` against a DB at baseline+tenancy. If Payload reports no schema changes, no migration. Review any SQL for data loss.
- [ ] **Step 5:** Verify: `test:int` passes (all existing tests); rehearsal on a fresh prod-dump restore following docs/deploy.md exactly (adoption SQL → `payload migrate` → `build` → `start -p 3100`) → `/`, `/live`, `/admin/login`, `/api/fest/scoreboard` return 200; then stop the server and drop scratch DBs.
- [ ] **Step 6:** `docs/deploy.md`: VPS needs Node ≥ 24.22.3 before deploying this release; fix "Later schema changes" to use stop → backup → `pnpm payload migrate` → build → start; say `payload migrate` reads the production `.env` (DATABASE_URL) and runs with `NODE_ENV=production`.
- [ ] **Step 7:** Commit: `chore: upgrade to payload 3.96, next 16 and react 19.3`.

### Task U2: TypeScript, lint and test tooling

**Files:** `package.json`, `pnpm-lock.yaml`, `eslint.config.mjs`, `vitest.config.mts`, `playwright.config.ts`, code needing TS 6 / lint fixes.

- [ ] **Step 1:** Bump `typescript` 6.0.3, `eslint` latest, `@eslint/eslintrc`, `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `jsdom`, `@testing-library/react`, `@types/node` (24.x), `cross-env`, `dotenv`, `prettier`, `playwright`, `@playwright/test`, `playwright-core`, `copyfiles`, `@types/escape-html`; install; `npx playwright install chromium`.
- [ ] **Step 2:** Replace `next lint` scripts (removed in Next 16) with the ESLint CLI (`eslint .` / `eslint . --fix`); make `eslint.config.mjs` work with ESLint 10 + `eslint-config-next` 16 flat config.
- [ ] **Step 3:** `npx tsc --noEmit` clean; `pnpm lint` reports no errors (warnings allowed only if they existed before — list them); `test:int` and `test:e2e` pass.
- [ ] **Step 4:** Commit: `chore: upgrade typescript, eslint, vitest and test tooling`.

### Task U3: Tailwind 4 and UI libraries

**Files:** `package.json`, `pnpm-lock.yaml`, `tailwind.config.mjs` (removed or reduced), `postcss.config.js`, global CSS, components using renamed classes/icons/APIs.

- [ ] **Step 1:** Before changing anything, screenshot (Playwright, 1440×900 and 375×812) `/`, `/live`, `/admin/login` from a production build against `sargamela_v2` with migrations applied in a scratch copy (never migrate `sargamela_v2` itself: use `sargamela_rehearsal` restored from the dump). Save under the SDD workspace `screens/before/`.
- [ ] **Step 2:** Upgrade `tailwindcss` 4 using the official upgrade tool (`npx @tailwindcss/upgrade`), `@tailwindcss/postcss`, `@tailwindcss/typography`; replace `tailwindcss-animate` with its v4-compatible successor; drop `autoprefixer` if v4 makes it redundant; bump `tailwind-merge` 3, `lucide-react` 1 (fix renamed icons), `framer-motion` 15, `class-variance-authority`, `@radix-ui/*`, `geist`, `react-hook-form`, `@tanstack/react-query`, `prism-react-renderer`, `sharp`, `bufferutil`, `@alejotoro-o/payload-real-time`, `postcss`.
- [ ] **Step 3:** `tsc`, lint, `test:int`, `test:e2e`, production build pass. Screenshot the same pages to `screens/after/`; compare each pair and fix visible regressions (spacing, colours, fonts, borders, animations). List any intentional differences.
- [ ] **Step 4:** Commit: `chore: upgrade tailwind 4 and ui libraries`.

### Task V1: UUID IDs

**Files:** `src/payload.config.ts`, `src/migrations/*` (delete baseline + tenancy; keep an empty `migrations` export and the build-phase guard), code and tests that assume numeric IDs, `src/payload-types.ts`.

- [ ] **Step 1: Failing test** `ids are uuids`: create an event and a participant → both ids match `/^[0-9a-f-]{36}$/`.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** `postgresAdapter({ idType: 'uuid', ... })`; delete the two migration files (+ their `.json`); `src/migrations/index.ts` exports `[]`.
- [ ] **Step 4:** Remove numeric-ID assumptions: `grep -rnE "parseInt\(|Number\(.*[iI]d|: number" src tests` over id handling (e.g. `calculatePoints.ts` `participantIdNum`), loose `==` between ids, `number` id types in helpers/hooks/tests. `generate:types`, `npx tsc --noEmit`, drop and recreate `sargamela_test`, `test:int` all pass.
- [ ] **Step 5:** Commit: `feat: switch to uuid ids and drop interim migrations`.

## Phase 2 — Event-scoped reads

> Nothing ships before Task 15's go-live. Execution order: U1 → V1 → U2 → U3 → Tasks 5–14 → Task 15.

### Task 5: Event settings/SEO readers

**Files:**
- Create: `src/utilities/events/getEventSettings.ts`
- Modify: `src/utilities/getGlobals.ts` (remove `getCachedGlobal` callers' need; keep file only if still used)
- Test: `tests/int/eventSettings.int.spec.ts`

**Interfaces:**
- Produces: `getEventSettings(payload: Payload, eventId: number, depth?: number): Promise<EventSetting>`, `getEventSeo(payload: Payload, eventId: number, depth?: number): Promise<EventSeo>`, `getCachedEventSettings(eventId, depth)` / `getCachedEventSeo(eventId, depth)` with cache key `[ 'eventSettings', String(eventId) ]` and tag `event_${eventId}_settings` (`..._seo`). Throws `EventSettingsMissingError` if none.

- [ ] **Step 1: Failing test** `returns settings of the requested event only`: two events with festName `A Fest` / `B Fest`; `getEventSettings(payload, b.id)` → `festName === 'B Fest'`.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement with `payload.find({ collection: 'eventSettings', where: { tenant: { equals: eventId } }, limit: 1, depth })`. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Add an `afterChange` hook on `eventSettings`/`eventSeo` calling `revalidateTag(`event_${tenantId}_settings`)` / `_seo` (skip when `context.disableRevalidate`). Commit: `feat: per-event settings and seo readers`.

### Task 6: `getCurrentEvent` resolver and admin preview

**Files:**
- Create: `src/utilities/events/matchEventByHost.ts`, `src/utilities/events/getCurrentEvent.ts`, `src/app/(frontend)/next/preview-event/route.ts`, `src/app/(frontend)/no-event.tsx` (rendered when resolver returns null)
- Test: `tests/int/getCurrentEvent.int.spec.ts`

**Interfaces:**
- Produces:
  - `normalizeHost(host: string | null): string | null`: lowercase, strip port, strip trailing dot, strip leading `www.`.
  - `matchEventByHost(host: string | null, events: { id: number; domains?: { domain: string }[] | null }[]): number | null`.
  - `getCurrentEvent({ payload, headers }: { payload: Payload; headers: Headers }): Promise<Event | null>`. Order: preview cookie `sargamela-event-preview` (event slug) **only if** `payload.auth({ headers })` returns a user → host match → `isActive` event → `null`.
  - `GET /next/preview-event?event=<slug>`: requires an authenticated user (else 401); sets the cookie (httpOnly, sameSite lax, path `/`) and redirects to `/`. `?clear=1` deletes it.

- [ ] **Step 1: Failing tests:**
  - `matchEventByHost normalizes host`: domains `[{domain:'2026.sargamela.elabins.com'}]`; hosts `2026.Sargamela.elabins.com:443`, `2026.sargamela.elabins.com.`, `www.2026.sargamela.elabins.com` all → that id; `sargamela.elabins.com` → `null`.
  - `falls back to active event`: unknown host → active event id.
  - `returns null with no active event and no match`.
  - `preview cookie ignored without admin`: anonymous headers with cookie for inactive event B → active event A.
  - `preview cookie honoured for admin`: headers with a valid admin JWT (`payload.login`) + cookie B → B.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit: `feat: resolve current event from preview, host or active flag`.

### Task 7: Scope `/api/fest/*` endpoints and points utilities

**Files:**
- Modify: `src/endpoints/index.ts`, `src/utilities/calculatePoints.ts`, `src/utilities/calculateParticipantPoints.ts`, `src/utilities/calculateParticipantPointsBreakdown.ts`
- Test: `tests/int/festEndpoints.int.spec.ts`

**Interfaces:**
- Consumes: `getCurrentEvent`, `getEventSettings`.
- Produces: `getFullData(payload, eventId)`, `getScoreboardData(payload, eventId)`, `getDetailedScoreboardData(payload, eventId)` (now exported for tests). Endpoint handlers call `getCurrentEvent({ payload: req.payload, headers: req.headers })` and return `404 { error: 'no-event' }` on null. Points utilities keep their signatures and derive the event from the participant's `tenant`.

- [ ] **Step 1: Failing test** `fest endpoints never mix events`: seed events A and B each with participant `Madrasa One`, category `Junior`, item `Song` (A: First = A's participant; B: no results). Assert `getScoreboardData(payload, b.id)` gives every participant 0 points and contains only B's participant IDs; `getDetailedScoreboardData(payload, a.id)` has exactly one table whose headers are `['Song']`. Also `calculateParticipantPoints(payload, aParticipant.id).totalPoints === 10` (group first, per A's settings) while B's settings have different points.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Thread `eventId` through; every `payload.find` on scoped collections adds `tenant: { equals: eventId }`; replace `findGlobal('settings')` with `getEventSettings`. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit: `feat: scope fest endpoints and points to the current event`.

### Task 8: Scope frontend, live page and admin components

**Files:**
- Modify: `src/app/(frontend)/layout.tsx`, `src/app/(frontend)/page.tsx`, `src/app/(frontend)/[slug]/page.tsx`, `src/app/(frontend)/(sitemaps)/pages-sitemap.xml/route.ts`, `src/utilities/getDocument.ts`, `src/components/FestSite/Home.tsx`, `src/app/(live)/live/page.tsx` (if it reads server data), `src/fields/GradesField/GradeSelectField.tsx`, `src/fields/TotalPointsField/TotalPointsField.tsx`, `src/fields/TotalPointsField/TotalPointsCell.tsx`, `src/fields/PointsSystemField/*`, `src/fields/ResultsField/*`
- Test: `tests/e2e/frontend.e2e.spec.ts`

**Interfaces:**
- Consumes: `getCurrentEvent`, `getCachedEventSettings`, `getCachedEventSeo`.
- Produces: server components get the event via `getCurrentEvent({ payload, headers: await headers() })`; `null` renders `no-event.tsx` with HTTP 404. Admin client components read the selected event from the plugin's client hook (`useTenantSelection` from `@payloadcms/plugin-multi-tenant/client`; confirm the export name in 3.96) and fetch `/api/eventSettings?where[tenant][equals]=<id>&limit=1`.

- [ ] **Step 1: Failing e2e** `home shows active event name`: seed (via a test-only Local API script run in `beforeAll`) events A (active, festName `Alpha Fest`) and B (`Beta Fest`); `page.goto('/')` shows `Alpha Fest`, not `Beta Fest`. Then set B active and reload: shows `Beta Fest`.
- [ ] **Step 2:** Run `npx pnpm@10 test:e2e`, expect FAIL. **Step 3:** Replace every `findGlobal` / unscoped `find` in the listed files (`grep -rn "findGlobal\|getCachedGlobal\|globals/settings" src` must return nothing outside legacy globals). `[slug]` page and sitemap filter pages by `tenant`. Cache keys include the event id.
- [ ] **Step 3b:** Remove the seed routes `src/app/(frontend)/next/seed/route.ts`, `src/app/(frontend)/next/seed-event/route.ts`, `src/endpoints/seed/*`, and the `SeedButton` / `SeedEventButton` entries in `src/components/BeforeDashboard` (cloning replaces seeding; seeding into a global-less schema would create untenanted data).
- [ ] **Step 4:** Run e2e and int, expect PASS. Manually: in admin, switch event in the picker → GradeSelectField options change to that event's grades.
- [ ] **Step 5:** Commit: `feat: scope site, live page and admin fields to the current event`.

### Task 9: Drop legacy globals

**Files:**
- Delete: `src/globals/Settings.ts`, `src/globals/SEO.ts`, `src/globals/hooks.ts` (if unused), `src/utilities/getGlobals.ts` (if unused)
- Modify: `src/globals/index.ts`, `src/payload.config.ts`

- [ ] **Step 1:** Remove globals from config (no migration: Task 15 generates the schema; its import reads legacy globals straight from the legacy DB).
- [ ] **Step 2:** `grep -rn "slug: 'settings'\|slug: 'seo'\|findGlobal" src` returns nothing.
- [ ] **Step 3:** `generate:types`, `tsc --noEmit`, `test:int`, `test:e2e` pass. Commit: `refactor: remove legacy settings and seo globals`.

## Phase 3 — Locking and cloning

### Task 10: Locked events reject writes

**Files:**
- Create: `src/hooks/rejectIfEventLocked.ts`
- Modify: the six tenant-scoped collection configs (add the hook to `beforeChange` and `beforeDelete`)
- Test: `tests/int/locking.int.spec.ts`

**Interfaces:**
- Produces: `rejectIfEventLockedBeforeChange: CollectionBeforeChangeHook`, `rejectIfEventLockedBeforeDelete: CollectionBeforeDeleteHook`. They read the tenant from `data.tenant ?? originalDoc.tenant` (or `findByID` with `req` for delete), load the event with `req`, and throw `APIError('This event is locked. Unlock it to make changes.', 403)` when `locked`. Bypass when `req.context.allowLockedWrite === true` (used by nothing today; documents the escape hatch).

- [ ] **Step 1: Failing tests:** `locked event rejects item update`; `locked event rejects bulk update` (`payload.update({ collection: 'competitionItems', where: { tenant: { equals: locked.id } }, data: { order: 9 } })` → `errors.length > 0` and no doc changed); `locked event rejects delete`; `unlocking re-allows edits`; `unlocked event unaffected`.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement and attach. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit: `feat: lock finished events against edits`.

### Task 11: Clone an event

**Files:**
- Create: `src/collections/Events/cloneEvent.ts`, `src/collections/Events/endpoints/clone.ts`, `src/components/Admin/CloneEventButton.tsx`
- Modify: `src/collections/Events/index.ts` (endpoint + `ui` field rendering the button on the edit view)
- Test: `tests/int/clone.int.spec.ts`

**Interfaces:**
- Produces:
  - `cloneEvent({ req, sourceEventId, name, slug }: { req: PayloadRequest; sourceEventId: number; name: string; slug: string }): Promise<Event>`. Order: create event (`isActive: false`, `locked: false`, no domains, `context.skipEnsureSingleActive`); copy `eventSettings`, `eventSeo`; categories (map old→new id); participants (map); items with `category` re-pointed, `results: { First: null, Second: null, Third: null }`, `grade: []`; pages (strip `id`, timestamps, versions; new docs saved as draft if the collection has drafts). Media IDs reused. Every call passes `req`.
  - `POST /api/events/:id/clone` body `{ name: string; slug: string }`: 401 without user; 400 on missing fields or duplicate slug; uses `initTransaction(req)` / `commitTransaction(req)` / `killTransaction(req)` from `payload`; returns `201 { id, slug }`.
  - `CloneEventButton`: client component on the event edit view; prompts for name and slug, POSTs, then navigates to the new event's edit page.

- [ ] **Step 1: Failing tests:**
  - `clone copies structure without results`: source with 2 categories, 3 participants, 3 items (one with First set and one grade). Clone → new event has 2/3/3 docs, each item's `category` belongs to the new event, all results null, all `grade` arrays empty, settings festName equal to source's, source untouched.
  - `clone from locked event works`.
  - `clone is never active`: source active → clone `isActive === false`, source still active.
  - `clone rolls back on failure`: wrap `req.payload.create` with `vi.spyOn` so the first `competitionItems` create throws; call the endpoint handler. Expect a 500, and `events`, `eventSettings`, `competitionCategories`, `participants`, `competitionItems` counts all unchanged.
  - `clone rejects duplicate slug`: 400, nothing created.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement `cloneEvent`, endpoint, button; `generate:importmap`. **Step 4:** Run, expect PASS. Manual: clone the local `Sargamela 2026-27` in admin, switch the picker to it, see empty results.
- [ ] **Step 5:** Commit: `feat: clone events from the admin`.

### Task 12: Bulk importers respect events

**Files:**
- Modify: `src/plugins/plugin-import-export.ts`, `src/plugins/plugin-json-importer.ts` or `src/plugins/index.ts`

- [ ] **Step 1:** Fix `eventCategories` → `competitionCategories` in import-export config.
- [ ] **Step 2:** Check whether `payloadcms-json-importer` lets the created docs receive `tenant` (via the plugin's tenant default from the admin cookie, or a hook). Test manually: import one participant with the picker on event B → it lands in B; with B locked → rejected. If it can't, remove `jsonImporter` from `src/plugins/index.ts` and note it in `docs/deploy.md`.
- [ ] **Step 3:** Same manual check for import-export import. Commit: `fix: keep bulk imports inside the selected event`.

## Phase 4 — Subdomains

### Task 13: Per-event URLs and caches

**Files:**
- Modify: `src/utilities/getURL.ts`, `src/utilities/generateMeta.ts`, `src/app/(frontend)/layout.tsx` (`generateMetadata`), `src/app/(frontend)/(sitemaps)/pages-sitemap.xml/route.ts`, `next-sitemap.config.cjs`
- Test: `tests/int/getURL.int.spec.ts`

**Interfaces:**
- Produces: `getRequestURL(headers: Headers): string` = `${x-forwarded-proto ?? 'https'}://${normalizeHost(x-forwarded-host ?? host)}`, falling back to `getServerSideURL()` when no host. Metadata, canonical, OG and sitemap URLs use it.

- [ ] **Step 1: Failing test** `uses forwarded host`: headers `{ 'x-forwarded-host': '2026.sargamela.elabins.com', 'x-forwarded-proto': 'https' }` → `https://2026.sargamela.elabins.com`.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement; ensure every `unstable_cache` key and tag touched in Tasks 5 and 8 includes the event id (`grep -rn unstable_cache src`). **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit: `feat: build urls from the request host`.

### Task 14: Proxy and TLS runbook

**Files:**
- Modify: `docs/deploy.md`

- [ ] **Step 1:** Document the aaPanel nginx site for `*.sargamela.elabins.com` → `127.0.0.1:3000` with `proxy_set_header Host $host; proxy_set_header X-Forwarded-Host $host; proxy_set_header X-Forwarded-Proto $scheme;`, a wildcard certificate via DNS challenge, and "adding an event subdomain = add the hostname to the event's Domains".
- [ ] **Step 2:** Local check: add `127.0.0.1 2026.sargamela.test` to `/etc/hosts`, set that domain on a cloned event, open `http://2026.sargamela.test:3000` → that event's fest name; `http://localhost:3000` → active event.
- [ ] **Step 3:** Commit: `docs: subdomain proxy and tls runbook`.

## Phase 5 — Go-live

### Task 15: `initial` migration, legacy import, rehearsal, runbook

**Files:**
- Create: `src/migrations/<timestamp>_initial.ts` (+ `.json`), `scripts/import-legacy.ts`, `scripts/verify-import.ts`
- Modify: `docs/deploy.md` (rewrite), `README.md`
- Test: `tests/int/importLegacy.int.spec.ts`

**Interfaces:**
- `pnpm payload run scripts/import-legacy.ts` with `LEGACY_DATABASE_URL` (source) and `DATABASE_URL` (target, empty, migrated). Behaviour exactly as the spec's "Schema and data move" section: new UUID per row, per-collection old→new id map rewriting every reference, event `sargamela-2026-27` created active, legacy settings/seo (+ array tables) → eventSettings/eventSeo, users with hash+salt, media rows (same filenames), forms/redirects if present; skips preferences, locked docs, sessions, migrations; one transaction; refuses a non-empty target; prints per-collection counts.
- `pnpm payload run scripts/verify-import.ts`: compares legacy vs new — counts per collection, every relationship resolves, scoreboard output (`getScoreboardData` / `getDetailedScoreboardData` for the event) equals the legacy computation, eventSettings values equal legacy settings.

- [ ] **Step 1:** On an empty scratch DB generate `migrate:create initial`; confirm `payload migrate` on an empty DB builds the full schema and `payload_migrations` holds only `initial`.
- [ ] **Step 2: Failing int test** `imports a legacy fixture`: a small legacy-shaped fixture DB (integer ids, settings/seo globals, 2 participants, 1 category, 2 items with results and one grade, 1 user, 1 media) → after import: counts match, item results/grades point at the new participant UUIDs, event active, eventSettings grade system equals legacy, user can `payload.login` with the legacy password.
- [ ] **Step 3:** Implement import + verify scripts. Run test, expect PASS.
- [ ] **Step 4:** Full rehearsal from `~/Downloads/sargamela.dump`: restore → legacy DB; empty new DB → `payload migrate` → import → verify (all green) → build → `start -p 3100` → `/`, `/live`, `/admin/login`, `/api/fest/scoreboard` 200 and scoreboard equals legacy → log in as a legacy user. Repeat until a full run is clean; drop scratch DBs.
- [ ] **Step 5:** Rewrite `docs/deploy.md`: freeze → fresh `pg_dump` → restore as legacy DB → create empty DB → `payload migrate` → import → verify → switch `DATABASE_URL` → build → start; rollback = point `DATABASE_URL` back at the untouched old DB + redeploy previous build; Node ≥ 24.22.3 on the VPS; media folder unchanged.
- [ ] **Step 6:** Commit: `feat: single initial migration and legacy import for go-live`.
