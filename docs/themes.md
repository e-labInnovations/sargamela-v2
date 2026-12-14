# Event themes

Every event (yearly fest) has its own look on the public site. Event admins set it in the admin panel; no code changes are needed.

## Pick a theme

1. Open **Event Settings** for the event, then the **Appearance** tab.
2. Choose a **Theme**: Classic (red & gold, the original look), Emerald, Royal purple, Sunset orange, Ocean blue, Maroon & gold, or **Custom colours**.
3. Save. The public site picks it up within about a minute (settings are cached).

Each preset has a matching light and dark version, and text colours are chosen so they stay readable (at least 4.5:1 contrast) on their backgrounds.

## Build a custom theme

Choose **Custom colours** and fill in up to four hex colours (`#rrggbb` or `#rgb`):

- **Primary**: header, active tab, buttons, rank 1 card.
- **Accent**: highlights such as badges and underlines.
- **Light background** and **Dark background**: the page background in each mode.

The site derives every other colour (cards, borders, muted text, text on primary) from these. Anything left empty or not a valid hex colour falls back to the Classic value. Very light primaries and dark backgrounds are adjusted automatically to keep text readable.

## Default mode and visitor toggle

- **Default mode**: `Light` (default), `Dark`, or `System` (follows the visitor's device).
- **Allow visitors to switch**: on by default. When on, a sun/moon button appears in the header and menu, and the visitor's choice is remembered in their browser (`sargamela-color-mode`). When off, everyone sees the default mode and any saved choice is ignored.

## What is not themed

The big-screen live display (`/live`) and the admin panel keep their own fixed colours. Gold, silver and bronze are used only for 1st, 2nd and 3rd place markers, in every theme.
