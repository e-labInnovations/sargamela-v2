# Event themes

Every event (yearly fest) has its own look on the public site. Event admins set it in the admin panel; no code changes are needed.

## Pick a theme

1. Open **Event Settings** for the event, then the **Appearance** tab.
2. Choose a **Theme**: Classic (red & gold, the original look), Emerald, Royal purple, Sunset orange, Ocean blue, Maroon & gold, **Custom colours**, or **Pasted theme (AI)**.
3. Save. The public site shows the new theme on the next page load.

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

## AI-made themes

In Event Settings, Appearance tab, the "Make a theme with AI" panel lets you create a brand new look with ChatGPT or any similar AI.

1. Optionally describe the style (for example "green and gold, Kerala festival, calm").
2. Click **Copy prompt** and paste it into the AI. The prompt names every colour the site uses, in light and dark, and asks for JSON only.
3. Paste the AI's reply into **Paste the AI response** (extra text and code fences around the JSON are fine) and click **Preview**.
4. Preview lists problems, automatic fixes and notes, then shows a light and a dark mock of the site. Colours may be hex (`#rgb` or `#rrggbb`) or `H S% L%`.
   - Missing colours (or a whole missing dark mode) are derived from the pasted primary and background.
   - Text colours that fail the 4.5:1 contrast rule are adjusted automatically; the list says which. This includes the primary colour (it is also used as text on the page), muted text, the medal colours and the accent used on the dark hero and footer. A `success` colour outside green is moved back into the green range.
   - Unknown or invalid values are ignored with a note, so nothing unsafe reaches the page.
5. Click **Use this theme**, then **Save**. The theme preset becomes "Pasted theme (AI)". Contrast is enforced again when the site renders. If the stored theme is ever invalid the site falls back to Classic.

To change it later, paste a new reply and apply it. Choosing another preset keeps the stored pasted theme but ignores it.

The `success` colour (first place in the pivot table, the Live status) should stay green in every theme; if the AI leaves it out, a green is derived.
