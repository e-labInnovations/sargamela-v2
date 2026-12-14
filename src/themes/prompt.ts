import { TOKEN_NAMES, type ThemeTokenName } from './tokens'

const PURPOSE: Record<ThemeTokenName, string> = {
  background: 'page background',
  foreground: 'main text colour on the page background',
  card: 'background of cards and panels',
  'card-foreground': 'text colour on cards',
  popover: 'background of menus and popups',
  'popover-foreground': 'text colour on menus and popups',
  primary: 'brand colour for buttons and highlights',
  'primary-foreground': 'text colour on primary buttons',
  secondary: 'subtle background for secondary buttons and chips',
  'secondary-foreground': 'text colour on secondary backgrounds',
  muted: 'subtle background for quiet areas such as table stripes',
  'muted-foreground': 'dimmed text colour on the page background (captions, hints)',
  accent: 'secondary highlight colour for badges and hover states',
  'accent-foreground': 'text colour on accent backgrounds',
  'accent-on-dark':
    'accent-coloured text on the always-near-black hero banner and footer (a light, readable version of the accent)',
  destructive: 'colour for delete or danger actions',
  'destructive-foreground': 'text colour on destructive buttons',
  border: 'borders and dividers',
  input: 'borders of form inputs',
  ring: 'focus outline colour',
  success:
    'green colour for success states: first-place table cells and the Live status (keep it green)',
  'success-foreground': 'text colour on success backgrounds',
  warning: 'background of warning notices',
  error: 'background of error notices',
  header: 'background of the site header bar',
  'header-foreground': 'text colour on the header bar',
  gold: 'first-place medal colour',
  silver: 'second-place medal colour',
  bronze: 'third-place medal colour',
}

export const buildThemePrompt = (opts: { description?: string; festName?: string }): string => {
  const festName = opts.festName?.trim()
  const description = opts.description?.trim()
  const tokenLines = TOKEN_NAMES.map((t) => `- ${t}: ${PURPOSE[t]}`).join('\n')
  const shape = `{
  "name": "Short theme name",
  "light": { ${TOKEN_NAMES.map((t) => `"${t}": "#rrggbb"`).join(', ')} },
  "dark": { ${TOKEN_NAMES.map((t) => `"${t}": "#rrggbb"`).join(', ')} }
}`
  return [
    'You are a UI colour designer. Design a colour theme for a school arts-festival website (scoreboards, results tables, news, schedules).',
    festName ? `The festival is called "${festName}".` : '',
    description ? `Style requested by the organiser: ${description}` : '',
    '',
    'Reply with JSON ONLY (no prose, no markdown fences) in exactly this shape, where every value is a hex colour like "#1a2b3c":',
    shape,
    '',
    'Both "light" and "dark" must contain every one of these colour tokens:',
    tokenLines,
    '',
    'Readability rules. Contrast ratio (WCAG) must be at least 4.5:1 for each of these pairs, in both light and dark:',
    '- foreground on background',
    '- card-foreground on card',
    '- primary-foreground on primary',
    '- primary on background (primary is also used as text and in numbers)',
    '- primary on card',
    '- muted-foreground on background, card and muted',
    '- header-foreground on header',
    '- accent-on-dark on near-black (#050505)',
    '- gold, silver and bronze must each be light enough for near-black text (4.5:1)',
    'The light theme should have a light background and the dark theme a dark background. Keep gold, silver and bronze recognisable as medal colours.',
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n')
}
