# Multi-tenant events — design

Date: 2026-12-13
Status: approved 2026-12-13; revised 2026-12-13 (UUID IDs; single `initial` migration + legacy import)

## Intent

Today one production site serves one Sargamela event. Each new event is set up by
overwriting the previous event's data (categories, items, participants, results,
grades, settings). Past events are lost.

Goal: every event is its own **tenant**. Old events stay exactly as they were.
A new event starts as a **clone** of an existing one and is then edited. The
public site and the live screen show the **active** event by default, and each
event can later get its **own subdomain** served by the same app, showing that
event's data.

## Goals

- Every event-specific record belongs to exactly one event.
- Admin works inside one selected event at a time (event picker).
- Clone an event into a new one in one action.
- Mark one event active; main domain and live screen show it.
- Subdomain → event mapping, so past and current events stay viewable at their own URL.
- Finished events can be locked against edits.
- Existing prod data becomes the first event with no visible change to the site.

## Non-goals

- Per-event user accounts or per-event admin permissions (all admins see all events).
  The plugin supports it; not wired up now.
- Cross-year analytics (e.g. one madrasa's results over several years).
- Re-enabling the real-time plugin (currently disabled in `src/plugins/index.ts`).
- Separate deployments or databases per event.
- Fixing the pivot-table "green cell" logic (tracked separately).

## Anti-goals (would count as failure even if it "works")

- Any page, endpoint or live screen mixing data from two events.
- Editing a past event's results by accident because the wrong event was selected.
- A clone that half-completes and leaves a broken event behind.
- The migration changing what the current prod site shows.

## Constraints

- Payload 3.69.0, Postgres (`@payloadcms/db-postgres`), Next.js 15.4.
- Plugin: `@payloadcms/plugin-multi-tenant`, pinned to the same version as other
  Payload packages (3.96.0 after the dependency upgrade).
- **Prod has no migrations**: `payload_migrations` contains only the `dev` push
  marker (batch -1). The schema was created by dev-mode push, with integer IDs. Prod's
  database is left untouched; the new schema is built in a new database (see Schema and data move).
- Server-side Local API calls bypass access control by default, so the plugin's
  automatic tenant filtering does **not** protect `payload.find` calls in
  endpoints/utilities. Every such call needs an explicit tenant filter.
- Client code calls `/api/fest/*` with relative URLs, so the request Host header
  carries the subdomain to the endpoints.
- Hosting: aaPanel VPS with an nginx reverse proxy in front of the Next app.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Official multi-tenant plugin. Adds a tenant field + admin tenant picker; Settings/SEO become one-per-tenant collections (`isGlobal: true`). | Admin picker and scoping for free, maintained by Payload. Still must filter server queries by hand. |
| B | Hand-rolled `events` collection + `event` relationship on each collection. | No plugin dependency, but rebuilds the admin picker/scoping ourselves. |
| C | Separate database per event, chosen by subdomain. | Total isolation, but Payload holds one DB connection → one deployment per event; cloning becomes DB copying; no cross-event admin. Contradicts "one site, many events". |

The owner chose **A**.

## Decisions

### Tenant collection: `events`

Fields:
- `name` (text, required): e.g. "Sargamela 2026-27"
- `slug` (text, unique, required)
- `domains` (array of `domain` text, each unique across events): hostnames that map to this event, e.g. `2026.sargamela.elabins.com`
- `isActive` (checkbox): **at most one event active**, enforced in a `beforeChange`
  hook. Setting one active clears the flag on the others, in the same transaction (`req` passed through).
- `locked` (checkbox): see Locking.

### What is per event (tenant-scoped)

- `participants`: **per event, copied on clone** (decided by owner, so past events keep
  exactly the participants they had, even if a madrasa is later renamed or drops out)
- `competitionCategories`
- `competitionItems` (results and grades included)
- `eventSettings`: replaces the `settings` global, `isGlobal: true` (one per event).
  Same fields as today: fest name/description/date/status, participant label,
  logos/banner, intro slide, flash/ticker news, ad image, points system, grade system.
- `eventSeo`: replaces the `seo` global, `isGlobal: true`.
- `pages`: per event *(builder's call, approved as proposal: lets each event's site have its own pages)*.

### What stays shared

- `users`: one login sees all events.
- `media`: shared, so logos/banners can be reused across events *(proposal, not objected to)*.
- Plugin collections (forms, form submissions, redirects): shared unless the builder finds a reason otherwise.

### Resolving the current event for a request

One server helper, `getCurrentEvent(req | headers)`, used by **every** server-side
read path (layout, pages, sitemap, metadata, custom endpoints, point utilities):

0. **Admin preview**: a logged-in admin can view any event with an explicit preview
   selection (e.g. `?event=<slug>` that sets a preview cookie). The selection is ignored for
   anyone not logged in. It must carry through to `/api/fest/*` (the live screen calls these from
   `src/app/(live)/hooks/useFestData.ts`). *(Builder's call: without it, a cloned event can only be
   seen by activating it, which swaps the main site.)*
1. Host header matches an event's `domains` → that event (past or current).
2. Otherwise → the event with `isActive = true`.
3. Unknown host or no match → same as 2 (active event).
4. No active event → 404 / "no event" page, never data from an arbitrary event.

The main domain (`sargamela.elabins.com`) is simply not listed in any event's
`domains`, so it always shows the active event.

### Locking

`locked` event: create, update and delete of **any** document in that event's
tenant-scoped collections is rejected (collection access + `beforeChange`/`beforeDelete`
guard), except editing the `events` record itself to unlock it.
Cloning **from** a locked event is allowed.
*(Owner deferred this to the builder; the decision above is the builder's call, made to protect against
editing the wrong event through the picker.)*

### Cloning

An admin action (custom endpoint + button on the `events` edit view):
input = source event, new name, new slug. In **one transaction** (all nested
operations receive `req`):

1. Create the new event (inactive, unlocked, no domains).
2. Copy `eventSettings` and `eventSeo`.
3. Copy categories → keep an old→new ID map.
4. Copy participants → keep an old→new ID map.
5. Copy competition items, re-pointing `category` via the map, with
   **results (First/Second/Third) and grades cleared**.
6. Copy pages.
7. Media is shared, so copied docs keep the same media IDs.

Any failure rolls back everything. Hooks that would cause side effects during the copy
(e.g. the "one active" hook) must not fire, or must be safe; use a `context` flag.

### IDs: UUID (owner decision, revision 2026-12-13)

- Postgres adapter `idType: 'uuid'` for every collection. Code must not assume numeric IDs
  (no `parseInt` on IDs, no loose `==` between IDs of different types).

### Schema and data move: one migration + one import (owner decision, revision 2026-12-13)

Supersedes the earlier "baseline + tenancy migration applied in place" approach. Prod's database is
**never modified**; a new database is built and filled.

- **One migration, `initial`**, generated at the end of the work from the final config (UUID IDs,
  events, eventSettings, eventSeo, no legacy `settings`/`seo` globals). It creates the whole schema
  from an empty database. No other migrations exist at go-live; the earlier baseline/tenancy
  migrations are deleted.
- **One-time import script** (`scripts/import-legacy.ts`, run via `payload run`), reading the legacy
  database (the prod dump restored into its own database, given by `LEGACY_DATABASE_URL`) and writing
  into the new one:
  - every imported row gets a new UUID; an old-id → new-id map per collection rewrites every
    reference (relationships, uploads, array `_parent_id`, rels tables);
  - creates event "Sargamela 2026-27" (slug `sargamela-2026-27`, active, unlocked) and assigns all
    participants, categories, items and pages to it;
  - legacy `settings` / `seo` globals (and their array tables) → that event's `eventSettings` /
    `eventSeo`;
  - users copied with their password hash and salt so logins keep working;
  - media rows copied; filenames unchanged, so files on disk stay valid;
  - forms / form submissions / redirects copied if present;
  - not imported: `payload_preferences*`, `payload_locked_documents*`, `users_sessions`,
    `payload_migrations` (UI/session state; admins log in again);
  - runs in one transaction; prints per-collection counts; refuses to run if the target already has data.
- **Verification** compares legacy vs new: per-collection counts, every relationship resolves,
  scoreboard/points output identical for the event, settings values identical.
- **Go-live:** freeze admin edits → fresh `pg_dump` of prod → restore it as the legacy DB → create an
  empty new DB → `payload migrate` → run the import → verify → switch `DATABASE_URL` to the new DB →
  build → start. **Rollback:** point `DATABASE_URL` back at the untouched old DB and redeploy the
  previous build.
- Migrations run with `payload migrate` before the build (prod migrations are skipped during
  `next build`); dev-mode push never targets prod.
- Rehearse the whole go-live from `~/Downloads/sargamela.dump` until a full run is clean.

### Subdomains (later phase)

- nginx in aaPanel: wildcard `*.sargamela.elabins.com` → same Next app, `proxy_set_header Host $host`.
- Wildcard TLS certificate (DNS challenge).
- Adding an event subdomain = add the hostname to the event's `domains`. No server change.
- URL helpers (`getServerSideURL`, `NEXT_PUBLIC_SERVER_URL`, OG/canonical/sitemap URLs) must build
  URLs from the request host / event, not one global URL.
- Any cache (`unstable_cache` in `src/utilities/getGlobals.ts`, cache tags, fetch caches) must be keyed
  by event, never shared across events.

## Code that must change (known today)

- `src/globals/Settings.ts`, `src/globals/SEO.ts` → become tenant `isGlobal` collections.
- Global reads: `src/utilities/getGlobals.ts`, `src/app/(frontend)/layout.tsx`,
  `src/app/(frontend)/[slug]/page.tsx`, `src/components/FestSite/Home.tsx`,
  `src/endpoints/index.ts`, `src/utilities/calculatePoints.ts`,
  `src/utilities/calculateParticipantPoints.ts`, `src/utilities/calculateParticipantPointsBreakdown.ts`.
- Unfiltered `payload.find` calls in the same endpoints/utilities and in
  `src/app/(frontend)/(sitemaps)/pages-sitemap.xml/route.ts`, `src/utilities/getDocument.ts`.
- Admin field components that fetch `/api/globals/settings` directly
  (`src/fields/GradesField/GradeSelectField.tsx`, and any similar ones in `PointsSystemField`,
  `TotalPointsField`, `ResultsField`) must read the **selected event's** settings.
- Seed routes (`next/seed`, `next/seed-event`) must seed into a given event or be removed.
- Bulk import plugins (`src/plugins/plugin-json-importer.ts`, `src/plugins/plugin-import-export.ts`):
  must write into the selected event and respect locking, or be disabled. The import-export config
  lists `eventCategories`, which doesn't exist; it should be `competitionCategories`. *(Builder's call:
  verify `payloadcms-json-importer` can set the tenant; if not, disable it. Clone + admin editing covers new events.)*

## Timing

A fest is coming up; the date isn't fixed. So:
- The go-live runs on prod **before** data entry for the coming fest starts, or after it ends, never during.
  It needs a short freeze (no admin edits) and a fresh dump.
- Phases 1 → 2 → 3 come first (tenancy, scoped reads, cloning/locking). Subdomains (phase 4) are last
  and can slip past the fest.

## Phases

1. **Tenancy**: plugin, `events`, `eventSettings`, `eventSeo`; UUID IDs.
2. **Scoped reads**: `getCurrentEvent`, explicit tenant filters everywhere, admin components read
   the selected event, tests proving two events never mix.
3. **Locking + cloning**.
4. **Subdomains**: domain resolution, per-event URLs and caching, nginx + TLS.
5. **Go-live**: `initial` migration, legacy import script, full rehearsal from the prod dump, runbook.

Nothing is deployed before phase 5; the go-live ships phases 1–4 together (subdomain DNS/nginx can follow later).

## Left to the builder

- Exact field shapes and names, as long as the behaviour above holds.
- How the active/locked flags are shown in the admin.
- How the clone button looks and reports progress or errors.
- Test framework choice within the existing setup (vitest int tests, playwright e2e).
- Whether forms/redirects become per event, if a concrete need appears.
