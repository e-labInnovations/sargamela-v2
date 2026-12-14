# Event themes and dark mode — design

Status: owner asked to proceed without approval (2026-12-14: "plan and start work … don't wait for my approval"). Every decision below not in the owner's words is a builder's call, marked (call).

## Intent
Owner: "we need dark mode and style themes for frontend per theme, like set of themes to choose + completely new theme."
Each event's public site gets its own look: pick one of several ready-made themes, or build a completely custom one, and the site works in dark mode. Old events keep the look they had (themes are per-event settings, copied on clone).

## Goals
- Dark mode on the public site (the FestSite: home, scoreboard, categories, news, pivot tables, header, footer, mobile menu).
- A set of preset themes, chosen per event in Event Settings.
- A "Custom" theme built from a few colours entered in the admin.
- Per-event default colour mode (system / light / dark) and an on/off for a visitor light/dark toggle (call).

## Non-goals (call)
- Live screen (`/live`) keeps its broadcast look — projector output, high contrast by design.
- Admin panel theming (Payload has its own dark mode).
- Custom fonts per theme; per-page themes.

## Anti-goals
- Unreadable text: every theme, light and dark, must keep body text ≥ 4.5:1 contrast on its background; custom themes compute foreground colours rather than trusting input.
- A flash of the wrong theme on load.
- Breaking existing events: an event with no theme set renders exactly as "Classic" (today's look) in light mode.

## Design
- **Tokens.** The FestSite uses semantic Tailwind tokens only (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`/`text-primary-foreground`, `accent`, plus status colours `success`/`warning`/`error` and medal colours gold/silver/bronze tokens). Hard-coded `bg-white`, `text-gray-*`, etc. in FestSite are replaced.
- **Presets (call):** `classic` (today's look: news red/gold on white), `emerald`, `royal` (indigo + gold), `sunset` (orange + rose), `ocean` (teal + sky), `maroon` (deep maroon + gold, festival). Each defines light and dark token sets in CSS under `[data-fest-theme='<id>']` and `[data-fest-theme='<id>'][data-theme='dark']`.
- **Custom:** admin enters primary, accent, and optional light background and dark background (hex). Server validates hex, builds an inline `<style>` with HSL tokens for light and dark under `[data-fest-theme='custom']`, choosing foregrounds by contrast. Invalid/missing values fall back to Classic's.
- **Event Settings fields** (new "Appearance" tab): `theme.preset` (select, default `classic`), `theme.custom` group (shown when preset = custom), `theme.defaultMode` (`system` | `light` | `dark`, default `light`), `theme.allowVisitorToggle` (checkbox, default true).
- **Rendering:** root frontend layout sets `data-fest-theme` on `<html>` and passes the event's default mode to `InitTheme`. InitTheme (before paint) picks: visitor's saved choice (if toggle allowed) → event default (system resolves via `prefers-color-scheme`). localStorage key `sargamela-color-mode` (call; old `payload-theme` ignored). Header gets a small sun/moon toggle (also in mobile menu) when allowed.
- **Data/migration:** new columns on event_settings. Prod hasn't run the `initial` migration yet, so it is regenerated (same as the roles feature). Legacy import leaves the new fields at defaults. Clone copies theme with the rest of settings.

## Approaches considered
1. CSS variables per theme via data attributes (chosen): zero runtime cost, works with Tailwind tokens, no flash with InitTheme.
2. Tailwind classes per theme in JS (rejected: class explosion, no custom colours).
3. Runtime CSS-in-JS theme provider (rejected: flash, client-only, heavier).

## Left to the builder
Exact HSL values per preset (within contrast rules), toggle icon placement, the medal/status token names.

## Addendum (2026-12-14): AI-made themes — copy prompt, paste response, preview
Owner: "add style prompt copy and llm response paste option. Like if i need a brand new style, i need to copy the prompt and send to chatGPT or similar llm and past it's reponse and preview the style".
- New theme option `pasted` ("Pasted theme (AI)") alongside the presets and `custom` (call: name).
- Appearance tab gets a helper panel (call: admin UI field):
  1. optional text box "Describe the style you want" (e.g. "green and gold, Kerala festival, calm");
  2. **Copy prompt** button: copies a ready prompt that tells the LLM the exact JSON shape (all theme tokens, light and dark, hex colours), what each token is for, and the contrast rules, and to reply with JSON only. Includes the fest name (call);
  3. **Paste response** box; **Preview** shows errors (bad JSON, unknown/missing tokens, bad colours) and auto-fixes (text colours adjusted to reach contrast), then a side-by-side light and dark mock of the site (header, cards, scoreboard rows with gold/silver/bronze, buttons, muted text);
  4. **Use this theme** writes the parsed theme into the event's settings and selects `pasted`; saving the document stores it.
- Parsing tolerates code fences and text around the JSON, hex (`#rgb`/`#rrggbb`) or HSL triplets; missing tokens are derived from the pasted primary/background (call). Stored and rendered values are validated HSL triplets only, so pasted text never reaches the page's CSS raw.
- Readability rule is the same as presets: contrast is enforced on render, not just in preview.
- Migration regenerated again (new enum value, new JSON column).
