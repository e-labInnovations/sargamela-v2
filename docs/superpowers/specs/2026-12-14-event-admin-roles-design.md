# Event admin roles — design

Status: approved 2026-12-14
Date: 2026-12-14
Builds on: `2026-12-13-multi-tenant-events-design.md` (events as tenants, plugin `@payloadcms/plugin-multi-tenant` 3.96)

## Intent

Today every logged-in user can do everything: see and edit every event, activate, lock and clone events, and manage every user. Now that each fest is its own event, the owner wants two kinds of admin account:

- **Super admin** — everything (owner's words: "super admin everything").
- **Event admin** — manages their own event fully (owner's words: "event admins manage their own event fully"), and nothing outside it.

The point is to hand an event to its organizers without giving them other events, the site-wide settings, or the power to change who can log in.

## Goals

- A `role` on every user: `super-admin` or `event-admin`.
- Event admins are assigned one or more events, and see and edit only those.
- Super admins keep today's full access.
- Nobody can lock the owner out or promote themselves.

## Non-goals

- Finer roles inside an event (e.g. "results entry only").
- Invitations, emails or self sign-up.
- An audit log of who changed what.

## Anti-goals

- An event admin seeing or changing another event's data, through the admin, the REST API, preview, or bulk import.
- An event admin changing *which* event the main site or live screen shows (activating, domains). Editing the content of their own event, even when it is the active one, is "managing their own event fully" and is allowed.

## Approaches considered

- **A. The multi-tenant plugin's per-user event list (chosen).** Users get the plugin's `tenants` array. `userHasAccessToAllTenants` is true only for super admins; the plugin then limits the event picker, list views and reads/writes on the six event-scoped collections to each event admin's events. Hand-written rules cover only the shared collections and the events collection. Chosen because the plugin's tested scoping does the part where a mistake leaks data.
- **B. Own `events` field on users plus hand-written access on every collection.** Full control, but six collections of hand-written scoping and a custom picker filter; every future event collection must remember the rule.

## Decisions

Owner's decisions are marked (owner); the rest are proposals the owner accepted ("go with you suggested").

### Users collection

- `role`: select `super-admin` | `event-admin`, required, default `event-admin`, `saveToJWT: true`. Only super admins can set or change it (field-level create/update access).
- `tenants`: the plugin's default array field (each row: one event). Turned back on (`tenantsArrayField.includeDefaultField` default). Only super admins can create/update it (`arrayFieldAccess`, `tenantFieldAccess`). It has no meaning for super admins; leaving it empty is normal.
- Collection access:
  - read: super admin → all users; event admin → only themselves.
  - create, delete: super admin only.
  - update: super admin → anyone; event admin → only themselves (name, email, password), never `role` or `tenants`.
- The very first user (Payload's create-first-user screen on an empty database) becomes a super admin.
- Safety:
  - `PROTECTED_USERS` (hard-coded `ashad@elabins.com` plus the env list) can't be deleted (today) and can't be demoted from super admin (new).
  - The last remaining super admin can't be demoted or deleted.
- The plugin's users list filter (`useUsersTenantFilter`) stays off: event admins only ever see themselves, and super admins must see every user, including super admins with no events.

### Events collection

- read: super admin → all; event admin → only their events. (Public reads of events by the site use the Local API with access overridden, as today, so they are unaffected.)
- create, delete: super admin only.
- update: super admin → anything; event admin → their own events, `name` only. `slug`, `domains`, `isActive` and `locked` are super-admin-only fields (owner: activating and locking stay with the super admin, because they change the public site or freeze results).
- Clone (`POST /api/events/:id/clone` and its admin button): super admin only. The button is hidden for event admins.

### Event-scoped collections (participants, competition categories, competition items, pages, event settings, event SEO)

- Event admins have full create/read/update/delete within their events; the plugin adds the event constraint. Locking still refuses every write to a locked event, for every role.
- Super admins: unchanged.

### Shared collections

- **Media:** read stays public. Create and update: any logged-in admin (event admins upload logos and banners). Delete: super admin only, because media is shared and one event deleting a file can break another event.
- **Forms, redirects:** super admin only (all operations, including the admin view).
- **Form submissions:** public `create` stays open so site forms keep working; read, update, delete super admin only.
- Collections an event admin can't access disappear from their admin navigation (Payload hides them when read/admin access is false).

### Admin event picker

- Super admins: all events (today's behaviour, including the auto-select of the active event added in `b7a5a3f`).
- Event admins: only their events; the auto-select picks their first event when the active event isn't theirs.
- An event admin with no events assigned can log in but sees no event data; the dashboard should say "No events assigned — ask a super admin." rather than an empty, confusing admin.

### Preview

- The preview cookie (`sargamela-event-preview`) is honoured only when the logged-in user can access that event: super admin → any event; event admin → only their events. Otherwise it is ignored, as it is for visitors today.

### Bulk import / export (CSV)

- Runs with the logged-in user's access, so event admins import into and export from their own events only. Confirm with a test; no special code expected.

### Migration and data

- Prod has not yet run the new schema, so the single `initial` migration is **regenerated** to include `users.role` and the users-events table, rather than adding a second migration. (Builder's call; keeps the "one migration" rule from the previous spec.)
- `scripts/import-legacy.ts` sets every imported user to `super-admin` (both current prod accounts). The owner can downgrade `afthabpt2001@gmail.com` afterwards.
- `scripts/verify-import.ts` checks every imported user is a super admin.
- Local `sargamela_v2` is rebuilt from `sargamela_v2_legacy` after the migration changes (same steps as `docs/deploy.md`).

## Constraints

- Payload 3.96, `@payloadcms/plugin-multi-tenant` 3.96, Postgres, UUID ids (unchanged).
- Local API calls that pass `user` must set `overrideAccess: false` (AGENTS.md).
- Types regenerated (`generate:types`) and import map regenerated after the changes.
- Tests run against `sargamela_test` only.

## Tests that must exist

- An event admin can read and write their event's participants, items, settings, SEO and pages, and gets nothing (empty list / 403 / 404) for another event's, through the REST API.
- An event admin can't create, delete, clone, activate or lock events, or change slug/domains; can rename their own.
- An event admin can't read other users, create users, or change their own `role` or `tenants`.
- The last super admin and protected users can't be demoted or deleted.
- An event admin can upload media but not delete it; can't open forms or redirects.
- A preview cookie for another event is ignored for an event admin, honoured for a super admin.
- CSV import as an event admin can't write into another event.
- Import: all legacy users come out as super admins; verify script fails if not.

## Builder's calls (settled after the builder check)

1. **Public pages ignore the visitor's role.** Being logged in as an event admin must not hide or empty anything on the public site or live screen. Public reads (`getCurrentEvent`, `/api/fest/*`, the frontend page routes) read event data without the user's event scoping; the `[slug]` page's `overrideAccess: false` path is changed so a logged-in event admin still sees published pages of the event being shown. Draft preview of pages stays limited to events the user can access. Tests: an event admin logged in gets the same `/api/fest/scoreboard` and home page as a visitor, on the main domain and on another event's domain.
2. **Events over REST:** read is restricted (super admin all, event admin own). Nothing public reads `/api/events` over REST; `AdminDefaultEvent` does, as the logged-in user, and falls back to the first event it can see, which is the right result for an event admin.
3. **Users read-self:** no field references users today (checked: no `relationTo: 'users'`). If one is added later it must account for this.
4. **Guards:** protected users can't be demoted by anyone, including another super admin. The last-super-admin check runs in `beforeChange`/`beforeDelete` on the users collection, so it also covers bulk updates and deletes (Payload runs hooks per document).
5. **First user:** a `beforeValidate` hook sets `role: 'super-admin'` when the users collection is empty; otherwise the default stays `event-admin`.
6. **JWT:** `role` is saved to the JWT alongside the plugin's `tenants`, so `userHasAccessToAllTenants` needs no database read.
7. **No events assigned:** the dashboard shows the "No events assigned" message; the picker is empty.

## Left to the builder

- Exact field labels and admin descriptions.
- Where the "No events assigned" message lives (dashboard component).
- Hiding vs disabling the clone button for event admins.
