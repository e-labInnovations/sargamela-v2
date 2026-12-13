# Event Admin Roles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two account types — super admin (everything) and event admin (full control of their assigned events only).

**Architecture:** Users get a `role` select and the multi-tenant plugin's `tenants` array. `userHasAccessToAllTenants` is true only for super admins, so the plugin scopes the picker and the six event collections for event admins. Hand-written access covers users, events, media, forms, form submissions, redirects and search. Public reads stay role-blind. The single `initial` migration is regenerated and the legacy import makes every imported user a super admin.

**Tech Stack:** Payload 3.96, `@payloadcms/plugin-multi-tenant` 3.96, Next 16.5, Postgres, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-14-event-admin-roles-design.md`

## Global Constraints

- Roles are exactly `super-admin` and `event-admin`; field name `role`; default `event-admin`; `saveToJWT: true`.
- Plugin per-user field: default names — array `tenants`, row field `tenant` (relationship to `events`).
- Only super admins may set/change `role` or `tenants`, and only super admins may create/delete users, create/delete/clone events, or change an event's `slug`, `domains`, `isActive`, `locked`.
- Protected users = hard-coded `ashad@elabins.com` + `PROTECTED_USERS` env list: never deleted, never demoted. The last super admin is never demoted or deleted.
- First user created on an empty users collection becomes `super-admin`.
- Public site, `/api/fest/*` and live screen output must not depend on who is logged in.
- Preview cookie honoured only if the logged-in user can access that event.
- Locking keeps refusing every write to a locked event, for every role.
- Local API calls that pass `user` set `overrideAccess: false`. Hooks pass `req`.
- After schema changes: `npx pnpm@10 generate:types`; after component changes: `npx pnpm@10 generate:importmap`; `npx tsc --noEmit` clean.
- Tests only against `sargamela_test`. Never touch `sargamela_v2_legacy`.
- Run tools with `PATH=$HOME/.nvm/versions/node/v24.24.0/bin:$PATH` and `npx pnpm@10`.

## Review Focus

1. Event admin assigned to two events, picker set to the other one: must still see/edit both, never a third (Task 3 test with two assigned + one unassigned event).
2. Event admin sends `role`/`tenants` in a PATCH to their own user, or in a create, via REST: silently dropped or 403, never applied (Task 1 test).
3. Event admin PATCHes an event with `{ name, isActive: true }`: name may change, `isActive` must not (Task 2 test).
4. Logged-in event admin opens the main site / another event's domain: identical output to an anonymous visitor (Task 5 test).
5. Super admin demotes themselves while another super admin exists: allowed; when they are the last one: refused (Task 1 test).

---

### Task 1: Roles on users

**Files:**
- Create: `src/access/roles.ts`
- Modify: `src/collections/Users/index.ts`, `src/collections/Users/hooks.ts`, `src/plugins/plugin-multi-tenant.ts`, `src/payload-types.ts` (generated)
- Test: `tests/int/userRoles.int.spec.ts`, helper `tests/int/helpers/users.ts`

**Interfaces:**
- Produces (in `src/access/roles.ts`):
  - `type Role = 'super-admin' | 'event-admin'`
  - `isSuperAdmin(user: User | null | undefined): boolean`
  - `userEventIds(user: User | null | undefined): string[]` — ids from `user.tenants[].tenant` (id or populated doc)
  - `superAdminOnly: Access` (collection), `superAdminField: FieldAccess` (field)
  - `canAccessEvent(user, eventId: string): boolean` — super admin or id in `userEventIds`
- Produces (test helper `tests/int/helpers/users.ts`): `createTestUser(payload, { role, events?: string[], email? }): Promise<User>`, `deleteTestUser(payload, id)`.

- [ ] **Step 1: Failing tests** in `tests/int/userRoles.int.spec.ts` (all via Local API with `user` + `overrideAccess: false` unless noted):
  - `event admin reads only themselves`: `find users` → `docs.map(id)` equals `[self.id]`.
  - `event admin cannot create users`: create → throws `Forbidden`.
  - `event admin cannot change own role or tenants`: update self `{ role: 'super-admin', tenants: [{ tenant: otherEventId }], name: 'X' }` → after re-read (overrideAccess true) `role === 'event-admin'`, tenants unchanged, `name === 'X'`.
  - `super admin can set role and tenants`.
  - `protected user cannot be demoted`: create user with email `ashad@elabins.com` (if absent), super admin updates role to `event-admin` → throws.
  - `last super admin cannot be demoted or deleted`: with exactly one super admin in a fresh users state, demote → throws; delete → throws. With two, demoting one succeeds.
  - `first user becomes super admin`: covered by calling the exported hook `setFirstUserSuperAdmin` with a stubbed `req.payload.count` returning 0 → `data.role === 'super-admin'`; returning 1 → unchanged.
- [ ] **Step 2: Run** `npx pnpm@10 test:int tests/int/userRoles.int.spec.ts` → FAIL (no `role` field).
- [ ] **Step 3: Implement.**
  - `roles.ts` as above.
  - Users: `role` field (select, options above, required, default `event-admin`, `saveToJWT`, `access: { create: superAdminField, update: superAdminField }`, sidebar). Collection access: `read` → super admin `true`, else `{ id: { equals: user.id } }`; `create`/`delete` → `superAdminOnly`; `update` → super admin `true`, else self constraint; `admin` → authenticated. `defaultColumns: ['name','email','role']`.
  - Hooks in `hooks.ts`: `setFirstUserSuperAdmin` (beforeValidate, operation create, `req.payload.count({ collection:'users', req })` === 0 → role super-admin); `guardSuperAdmins` (beforeChange on update: if originalDoc.role super-admin and data.role === 'event-admin' → throw `APIError` 403 when email protected or super-admin count ≤ 1); extend `preventProtectedUserDeletion` to also refuse deleting the last super admin. Export `PROTECTED_USERS` helper `isProtectedEmail(email)`.
  - Plugin: remove `tenantsArrayField: { includeDefaultField: false }`, set `tenantsArrayField: { arrayFieldAccess: { create: superAdminField, update: superAdminField }, tenantFieldAccess: { create: superAdminField, update: superAdminField } }`; `userHasAccessToAllTenants: (user) => isSuperAdmin(user)`. Keep `useUsersTenantFilter: false`, `useTenantsListFilter: false`.
  - `generate:types`.
- [ ] **Step 4: Run** the test file → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat: super admin and event admin roles on users`.

### Task 2: Events collection access

**Files:**
- Modify: `src/collections/Events/index.ts`, `src/collections/Events/endpoints/clone.ts`, `src/components/Admin/CloneEventButton.tsx`
- Test: `tests/int/eventsAccess.int.spec.ts`

**Interfaces:** Consumes Task 1 `isSuperAdmin`, `userEventIds`, `superAdminOnly`, `superAdminField`, `createTestUser`.

- [ ] **Step 1: Failing tests** (event admin assigned to event A only, event B exists):
  - reads events → ids equal `[A]`.
  - create event → Forbidden; delete A → Forbidden.
  - update A `{ name: 'Renamed', isActive: true, locked: true, slug: 'x', domains: [{ domain: 'x.test' }] }` → re-read: name `Renamed`, `isActive`/`locked`/`slug`/`domains` unchanged.
  - update B `{ name }` → Forbidden / NotFound.
  - clone endpoint handler with event admin `req.user` → 403; with super admin → 201 as before.
  - super admin: all of the above allowed.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Access: `read` super → true, event admin → `{ id: { in: userEventIds(user) } }`, no user → `false`; `create`/`delete` `superAdminOnly`; `update` super → true, event admin → `{ id: { in: … } }`. Field access `update: superAdminField` (and create) on `slug`, `domains`, `isActive`, `locked`. Clone handler: `if (!isSuperAdmin(req.user)) return 403`. `CloneEventButton`: `useAuth()`; render nothing unless `user.role === 'super-admin'`. Update the collection comment that says read is public. Confirm every server-side events read (`getEventsCache`, `getActiveEvent`, `matchEventByHost` sources, `resolveCurrentEvent`) runs without `user`/with override so public resolution is unaffected; existing `getCurrentEvent`/`eventsCache` tests must stay green.
- [ ] **Step 4: Run** this file + `getCurrentEvent`, `eventsCache`, `clone` specs → PASS.
- [ ] **Step 5: Commit** `feat: events are managed by super admins, renamed by their event admins`.

### Task 3: Event-scoped data and admin experience for event admins

**Files:**
- Modify: `src/components/AdminDefaultEvent/index.tsx` (only if test shows a gap), `src/components/BeforeDashboard/index.tsx`
- Create: `src/components/BeforeDashboard/NoEventsNotice.tsx` (client)
- Test: `tests/int/eventAdminScope.int.spec.ts`

**Interfaces:** Consumes Task 1 helpers.

- [ ] **Step 1: Failing/pinning tests** (event admin assigned A and B, event C unassigned; seed each with `seedEventData`):
  - participants/categories/items/pages/eventSettings/eventSeo `find` → only A and B rows.
  - create participant in C → Forbidden; update/delete C row → NotFound/Forbidden.
  - create/update/delete in A → OK.
  - lock A (as super admin), event admin update A row → refused with the locked message.
- [ ] **Step 2: Run** → expect PASS for plugin-provided scoping once Task 1 landed; any FAIL is a gap to fix in this task.
- [ ] **Step 3: Implement** `NoEventsNotice`: client component using `useAuth()`; renders a `Banner` "No events assigned — ask a super admin." when `user.role === 'event-admin'` and `userEventIds(user)` is empty; mounted at the top of `BeforeDashboard`. Replace the template "Welcome to your dashboard!" banner's Payload doc links with a one-line "Pick an event in the menu to manage it." (keep it short).
- [ ] **Step 4: Run** test file, `generate:importmap`, tsc → clean.
- [ ] **Step 5: Commit** `feat: event admins see and edit only their events`.

### Task 4: Shared collections

**Files:**
- Modify: `src/collections/Media.ts`, `src/plugins/plugin-form-builder.ts`, `src/plugins/plugin-redirect.ts`, `src/plugins/plugin-search.ts`
- Test: `tests/int/sharedAccess.int.spec.ts`

- [ ] **Step 1: Failing tests:**
  - event admin: media create OK, update OK, delete → Forbidden; super admin delete OK.
  - event admin: forms/redirects/search `find` → Forbidden; form-submissions `find` → Forbidden.
  - anonymous: form-submissions `create` (with a form id) → OK; media `find` → OK.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Media `delete: superAdminOnly`. Forms, redirects, search: `access` overrides read/create/update/delete `superAdminOnly` (search keeps public read if the frontend search page reads via REST without user — check `src/app/(frontend)/search`; if it uses the Local API with override, super-only read is fine). Form submissions: `create: anyone`, others `superAdminOnly`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: shared collections are super-admin managed`.

### Task 5: Public output is role-blind; preview respects access

**Files:**
- Modify: `src/utilities/events/getCurrentEvent.ts`, `src/app/(frontend)/[slug]/page.tsx` (only if test shows scoping leaks), `src/app/(frontend)/next/preview-event/route.ts`
- Test: extend `tests/int/getCurrentEvent.int.spec.ts`, `tests/int/festEndpoints.int.spec.ts`, `tests/int/previewEventRoute.int.spec.ts`

- [ ] **Step 1: Failing tests:**
  - preview cookie for event B with an event admin of A logged in → `resolveCurrentEvent` source is not `preview` (falls back to host/active); for event A → `preview`; super admin any → `preview`.
  - preview route `?event=<B slug>` as event admin of A → 403 (no cookie set); as super admin → sets cookie.
  - fest scoreboard handler with headers carrying an event admin (of an inactive event) token → body equals anonymous body.
  - page query for a published page of the shown event with an event-admin session → found.
- [ ] **Step 2: Run** → FAIL on preview cases.
- [ ] **Step 3: Implement** `canAccessEvent` check after `payload.auth` in `resolveCurrentEvent`; same check in the preview route. Fix page reads only if the page test fails.
- [ ] **Step 4: Run** the three spec files → PASS.
- [ ] **Step 5: Commit** `feat: preview limited to the user's events; public output ignores role`.

### Task 6: CSV import/export scoped

**Files:**
- Test: extend `tests/int/bulkImport.int.spec.ts`; Modify `src/plugins/plugin-import-export.ts` only if the test fails.

- [ ] **Step 1: Test:** event admin of A imports a CSV of participants whose rows carry `tenant: C` → no row created in C (rows rejected or forced to A); export as event admin of A contains only A rows.
- [ ] **Step 2: Run**; fix if FAIL (e.g. force `tenant` to the user's selected event or reject other ids in a `beforeValidate` on scoped collections when the user is an event admin).
- [ ] **Step 3: Commit** `test: csv import respects event admin scope`.

### Task 7: Migration, legacy import, local rebuild

**Files:**
- Modify: `src/migrations/*` (regenerated), `scripts/lib/legacyImport.ts`, `scripts/lib/verifyImport.ts`, `tests/int/importLegacy.int.spec.ts`, `docs/deploy.md`, `README.md`

- [ ] **Step 1: Failing test** in `importLegacy.int.spec.ts`: after import, every imported user has `role === 'super-admin'`; verify reports a FAIL line when one user is `event-admin`.
- [ ] **Step 2: Implement:** after inserting legacy `users`, run `UPDATE users SET role = 'super-admin'` in the same transaction; verify checks `count(*) where role <> 'super-admin' = 0` and that users count equals legacy users count.
- [ ] **Step 3: Regenerate the single migration:** delete `src/migrations/20261213_214730_initial.{ts,json}` and `index.ts` entries, run `npx pnpm@10 payload migrate:create initial` against an empty scratch DB `sargamela_scratch_roles`; confirm exactly one migration file pair exists.
- [ ] **Step 4: Rehearse:** drop+create `sargamela_v2`, `DATABASE_URL=…/sargamela_v2 NODE_ENV=production npx pnpm@10 payload migrate`, import from `sargamela_v2_legacy`, verify → `verify: OK`. Both users super admin. Drop scratch DB.
- [ ] **Step 5: Docs:** `deploy.md` — note roles, that both prod users become super admins, how to assign an event admin (Users → role + Events). README — Roles section (3–5 lines).
- [ ] **Step 6: Run** full `test:int`, tsc, lint (0 errors). **Commit** `feat: regenerate initial migration with roles; import users as super admins`.
