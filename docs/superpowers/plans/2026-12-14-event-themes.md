# Event Themes and Dark Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-event public-site themes (6 presets + custom colours) with light/dark mode.

**Architecture:** One TS source of truth for theme tokens (presets + custom builder) renders a small `<style>` server-side for the current event's theme; `<html data-fest-theme data-theme>` selects tokens; FestSite components use semantic Tailwind tokens only. Event Settings gains an "Appearance" tab. The single `initial` migration is regenerated.

**Tech Stack:** Payload 3.96, Next 16.5, Tailwind 4 (CSS-first, `@theme inline` tokens in `src/app/(frontend)/globals.css`), Vitest, Postgres.

**Spec:** docs/superpowers/specs/2026-12-14-event-themes-design.md

## Global Constraints
- Preset ids exactly: `classic`, `emerald`, `royal`, `sunset`, `ocean`, `maroon`, plus `custom`. Default `classic`.
- `classic` light must look like today's site (same backgrounds/text greys, news red/gold accents).
- Colour modes exactly: `system`, `light`, `dark`; default `light`. Visitor toggle default on.
- localStorage key `sargamela-color-mode`; values `light` | `dark` (absent = event default).
- Contrast: foreground on background, card-foreground on card, primary-foreground on primary, muted-foreground on background ≥ 4.5:1 for every preset in both modes, and for custom output.
- Hex input format `#rrggbb` or `#rgb` (case-insensitive); anything else ignored (fallback to classic values).
- Live screen `(live)` and admin are untouched.
- Commands: `export PATH=$HOME/.nvm/versions/node/v24.24.0/bin:$PATH`; `npx pnpm@10 …`. After schema change: `generate:types`; after component change: `generate:importmap`; `tsc --noEmit` clean; lint 0 errors; `test:int` all pass.
- Tests use only `sargamela_test` / scratch DBs `sargamela_scratch_*` (drop after). Never touch `sargamela_v2`, `sargamela_v2_legacy`. Never read/edit `.env`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit AGENTS.md. Never push.

## Review Focus
1. First paint: no light flash for a dark-default event or a visitor who chose dark (InitTheme runs before paint; `html{opacity:0}` gate still lifts).
2. Event with no theme data (legacy/imported) renders classic light without errors.
3. Custom theme with garbage hex / empty fields → classic fallback, no broken CSS, no CSS injection (values only ever emitted as validated HSL numbers).
4. Visitor toggle disabled → saved localStorage choice ignored.
5. Remaining hard-coded light colours in FestSite that become unreadable in dark (white text on white, gray-500 on black).

---

### Task 1: Theme core (tokens, presets, custom builder)

**Files:**
- Create: `src/themes/tokens.ts`, `src/themes/presets.ts`, `src/themes/buildThemeCss.ts`, `src/themes/colorMode.ts`
- Test: `tests/int/themes.int.spec.ts` (pure unit tests; no DB)

**Interfaces (produces):**
- `type ThemeTokenName = 'background'|'foreground'|'card'|'card-foreground'|'popover'|'popover-foreground'|'primary'|'primary-foreground'|'secondary'|'secondary-foreground'|'muted'|'muted-foreground'|'accent'|'accent-foreground'|'destructive'|'destructive-foreground'|'border'|'input'|'ring'|'success'|'warning'|'error'|'header'|'header-foreground'|'gold'|'silver'|'bronze'`
- `type TokenSet = Record<ThemeTokenName, string>` — values are HSL triplets `"H S% L%"` (same format as today's globals.css).
- `const PRESET_IDS = ['classic','emerald','royal','sunset','ocean','maroon'] as const`; `type PresetId`; `type ThemeId = PresetId | 'custom'`
- `const PRESETS: Record<PresetId, { label: string; light: TokenSet; dark: TokenSet }>`
- `const THEME_OPTIONS: { label: string; value: ThemeId }[]` (for the admin select)
- `type ThemeSettingsInput = { preset?: string|null; custom?: { primary?: string|null; accent?: string|null; lightBackground?: string|null; darkBackground?: string|null } | null; defaultMode?: string|null; allowVisitorToggle?: boolean|null } | null | undefined`
- `resolveTheme(input: ThemeSettingsInput): { id: ThemeId; light: TokenSet; dark: TokenSet; defaultMode: ColorMode; allowVisitorToggle: boolean }` — unknown preset → classic; custom built from hex.
- `buildThemeCss(resolved): string` — `[data-fest-theme='<id>']{--x: …}` and `[data-fest-theme='<id>'][data-theme='dark']{…}`; only validated tokens emitted.
- `parseHex(s: string): {r,g,b}|null`, `hexToHslTriplet(hex): string|null`, `contrastRatio(a: string, b: string): number` (HSL triplets).
- `colorMode.ts`: `COLOR_MODE_STORAGE_KEY = 'sargamela-color-mode'`, `type ColorMode = 'system'|'light'|'dark'`, `COLOR_MODES`.

- [ ] Step 1: Write failing tests: every preset × mode meets the 4 contrast pairs ≥ 4.5; `classic.light` background/foreground equal today's `0 0% 100%` / `222.2 84% 4.9%`; `resolveTheme(null).id === 'classic'` and defaultMode `light`, toggle true; `resolveTheme({preset:'nope'}).id === 'classic'`; custom with `primary:'#0f766e'` yields primary `hexToHslTriplet('#0f766e')` and primary-foreground with contrast ≥ 4.5; custom with `primary:'red;}body{x'` falls back to classic primary; `buildThemeCss` output never contains `;}` beyond rule ends from input, contains `[data-fest-theme='custom'][data-theme='dark']`; `#abc` parses as `#aabbcc`.
- [ ] Step 2: Run, see fail. Step 3: implement (custom: derive dark set from light by lowering background lightness / raising foreground; pick foreground black/white-ish by contrast; derive card/muted/border from background). Step 4: pass. Step 5: tsc, lint, commit `feat: theme tokens, presets and custom theme builder`.

### Task 2: Event Settings "Appearance" fields + migration

**Files:** Modify `src/globals/settingsFields.ts` (new tab "Appearance", group `theme`); regenerate `src/payload-types.ts`, importmap if needed, `src/migrations/*initial*` + `index.ts`. Test: extend `tests/int/eventSettings.int.spec.ts` and `tests/int/clone.int.spec.ts`.

**Interfaces:** Consumes `THEME_OPTIONS`, `COLOR_MODES` from Task 1. Produces `EventSetting['theme']` with fields `preset` (select, default `classic`, options from `THEME_OPTIONS`), `custom` group {`primary`,`accent`,`lightBackground`,`darkBackground`} (text, validate hex-or-empty using `parseHex`; `admin.condition` preset === 'custom'), `defaultMode` (select from COLOR_MODES, default `light`), `allowVisitorToggle` (checkbox, default true).

- [ ] Step 1: failing tests: a new event's settings have `theme.preset === 'classic'`, `defaultMode === 'light'`, `allowVisitorToggle === true`; saving `custom.primary: 'zzz'` is rejected with a validation error; clone copies `theme` (preset + custom colours).
- [ ] Step 2: implement fields; `generate:types`.
- [ ] Step 3: regenerate the single migration: delete `src/migrations/20261214_003042_initial.{ts,json}` and its `index.ts` entry, run `npx pnpm@10 payload migrate:create initial` with `DATABASE_URL` pointing at a fresh empty scratch DB (`sargamela_scratch_themes`, run `payload migrate` first is NOT needed — migrate:create diffs against the snapshot; confirm one pair exists); then on another fresh scratch DB run `payload migrate` and confirm `event_settings` has the theme columns; drop scratch DBs.
- [ ] Step 4: `importLegacy` test still passes (legacy rows get defaults). Full test:int, tsc, lint. Commit `feat: appearance settings per event; regenerate initial migration`.

### Task 3: Rendering — theme style, InitTheme, visitor toggle

**Files:** Modify `src/app/(frontend)/layout.tsx`, `src/providers/Theme/*` (InitTheme, ThemeProvider, shared, types; remove unused ThemeSelector if unreferenced), `src/app/(frontend)/globals.css` (tokens `header`, `gold`, `silver`, `bronze` mapped in `@theme inline`; keep `:root` classic defaults as fallback), `src/components/FestSite/Header.tsx` + `MobileMenuOverlay.tsx` (toggle). Create `src/components/FestSite/ColorModeToggle.tsx`. Test: `tests/int/themes.int.spec.ts` (InitTheme script decision function unit-tested as pure `pickInitialMode({stored, eventDefault, allowToggle, prefersDark}): 'light'|'dark'`).

**Interfaces:** layout resolves the current event's settings (reuse existing cached getter, depth 0) → `resolveTheme(settings?.theme)` → `<html data-fest-theme={id}>`, `<style id="fest-theme">{buildThemeCss(...)}</style>` in head, `<InitTheme defaultMode allowToggle />`. No event → classic/light.

- [ ] Step 1: failing tests for `pickInitialMode`: stored `dark` + toggle on → dark; stored `dark` + toggle off → event default; default `system` + prefersDark → dark; invalid stored → default.
- [ ] Step 2: implement; InitTheme inlines the same decision logic (serialize `pickInitialMode.toString()` or duplicate with a test that both agree on the cases); sets `data-theme` before paint; html opacity gate still lifts (keep `html[data-theme]` rule).
- [ ] Step 3: toggle (sun/moon, lucide icons, aria-label "Switch to dark mode"/"Switch to light mode") visible only when allowed; writes `sargamela-color-mode`; updates `data-theme` and `meta[name=theme-color]` not required.
- [ ] Step 4: Browser check (production build or dev on a port other than 3000 against a scratch DB seeded with one event): set event preset `royal`, default `dark` → first paint dark, no flash; toggle works and persists; toggle off → stored choice ignored. Record evidence in report. tsc, lint, test:int; commit `feat: per-event theme rendering and colour-mode toggle`.

### Task 4: FestSite on semantic tokens + visual pass + docs

**Files:** Modify all `src/components/FestSite/*.tsx` (and `src/components/Media` usages only if colour classes), `src/app/(frontend)/no-event.tsx`, `not-found.tsx`. Docs: README "Themes" section; `docs/themes.md` (how to choose/make a theme in admin).

- [ ] Step 1: replace hard-coded colour classes (`bg-white`, `bg-gray-*`, `text-gray-*`, `border-gray-*`, `slate-*`, `text-news-black`, status greens/yellows/reds, medal gold/silver/bronze, gradient category cards) with tokens (`bg-background`/`bg-card`/`text-foreground`/`text-muted-foreground`/`border-border`/`bg-primary`/`text-primary-foreground`/`bg-header`/`text-gold` …). Category gradient cards may keep a per-card palette but must keep white text readable in both modes. `grep -rnE "\b(bg|text|border|from|to|via)-(white|black|gray|slate)" src/components/FestSite` returns nothing except deliberate, commented exceptions.
- [ ] Step 2: Visual pass: Playwright script (scratch, not committed) screenshots home, scoreboard, categories, news, pivot at 390px and 1280px for `classic` light, `classic` dark, `royal` dark, `sunset` light, `custom` dark; inspect each; fix unreadable spots. Save screenshots under the SDD workspace and list them in the report. Compare `classic` light against a `main` screenshot: no visible regressions beyond token-equivalent shades.
- [ ] Step 3: docs; tsc, lint, test:int; commit `feat: themeable FestSite components; themes docs`.

### Task 5: AI-made theme — copy prompt, paste response, preview

**Files:** Create `src/themes/prompt.ts` (`buildThemePrompt`), `src/themes/pasted.ts` (`parsePastedTheme`), `src/components/admin/ThemePromptHelper/index.tsx` (client UI field) + small preview component; modify `src/themes/presets.ts` (`ThemeId` adds `'pasted'`, `THEME_OPTIONS` adds `{ label: 'Pasted theme (AI)', value: 'pasted' }`, `resolveTheme` handles pasted), `src/globals/settingsFields.ts` (`theme.pasted` json field, `admin.condition` preset === 'pasted', validate with `parsePastedTheme`; `ui` field `themePromptHelper` in the Appearance tab), regenerate types, importmap, single `initial` migration (same procedure as Task 2). Docs: add a section to `docs/themes.md`. Test: `tests/int/themes.int.spec.ts`, `tests/int/eventSettings.int.spec.ts`.

**Interfaces:**
- `buildThemePrompt(opts: { description?: string; festName?: string }): string` — names every `TOKEN_NAMES` entry with a one-line purpose, requires JSON only of shape `{ "name": string, "light": { <token>: "#rrggbb", … }, "dark": { … } }`, states contrast ≥ 4.5:1 for each text/background pair, and includes the description/fest name when given.
- `type PastedTheme = { name: string; light: TokenSet; dark: TokenSet }` (values are HSL triplets after parsing).
- `parsePastedTheme(input: unknown): { ok: true; theme: PastedTheme; fixes: string[]; warnings: string[] } | { ok: false; errors: string[] }` — input may be a string (extract the first `{…}` JSON object; strip ``` fences) or an object (stored JSON). Accepts `#rgb`/`#rrggbb`/`"H S% L%"`; unknown tokens → warning; missing tokens → derived from that mode's `primary`/`background` via `deriveTokens`, warning listed; neither `light.background` nor `light.primary` usable → error; foreground pairs below 4.5 → adjusted, listed in `fixes`.
- Stored value of `theme.pasted`: the parsed `PastedTheme` (triplets) — `resolveTheme({ preset: 'pasted', pasted })` re-runs `parsePastedTheme` on it; on failure falls back to classic.

- [ ] Step 1 (TDD): prompt contains all 27 token names, the JSON shape, "4.5", the description and fest name when passed; parse: fenced JSON with prose around → ok; `not json` → error; `#ABC` and `"222 47% 11%"` accepted; `light.background: "red;}"` → error or derived with warning, never emitted raw; missing `dark` → derived with warning; low-contrast `foreground` adjusted and listed in fixes; `resolveTheme({preset:'pasted', pasted: parsed.theme}).id === 'pasted'` and `buildThemeCss` contains `[data-fest-theme='pasted']`; settings save with garbage `theme.pasted` rejected.
- [ ] Step 2: implement core + fields; `generate:types`; regenerate migration (scratch DBs; drop after).
- [ ] Step 3: admin helper UI: description input, **Copy prompt** (navigator.clipboard; fallback select-text textarea), **Paste response** textarea, **Preview** (errors/warnings/fixes list + side-by-side light/dark mock rendered with inline CSS variables from the parsed tokens), **Use this theme** (sets `theme.pasted` via `useField` and `theme.preset` to `pasted`). `generate:importmap`.
- [ ] Step 4: browser check in admin (dev on port 3300, scratch DB): copy prompt works, paste a sample LLM response (write one realistic sample, including a fenced block), preview shows both modes, Use + Save, public site renders the pasted theme light and dark (screenshot into the SDD workspace `screens/`). tsc, lint 0 errors, full test:int; docs section; commit `feat: AI-made themes — prompt copy, response paste and preview`.
