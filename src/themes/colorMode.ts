export const COLOR_MODE_STORAGE_KEY = 'sargamela-color-mode'

export const COLOR_MODES = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
] as const

export type ColorMode = (typeof COLOR_MODES)[number]['value']

export const isColorMode = (v: unknown): v is ColorMode =>
  v === 'system' || v === 'light' || v === 'dark'

export type ResolvedMode = 'light' | 'dark'

/**
 * Decides the colour mode applied before first paint. A stored visitor choice wins only when the
 * event allows the toggle; otherwise the event default applies (`system` follows the OS).
 * Keep this function self-contained (no imports/closures): it is inlined into the init script.
 */
export function pickInitialMode(args: {
  stored: string | null | undefined
  eventDefault: string
  allowToggle: boolean
  prefersDark: boolean
}): ResolvedMode {
  if (args.allowToggle && (args.stored === 'light' || args.stored === 'dark')) return args.stored
  if (args.eventDefault === 'dark') return 'dark'
  if (args.eventDefault === 'system') return args.prefersDark ? 'dark' : 'light'
  return 'light'
}

/** Inline script run before paint: sets `data-theme` on <html>. */
export const buildInitScript = (opts: { defaultMode: ColorMode; allowToggle: boolean }): string =>
  `(function(){var pick=${pickInitialMode.toString()};var stored=null;try{stored=window.localStorage.getItem(${JSON.stringify(COLOR_MODE_STORAGE_KEY)})}catch(e){}var dark=false;try{dark=window.matchMedia('(prefers-color-scheme: dark)').matches}catch(e){}document.documentElement.setAttribute('data-theme',pick({stored:stored,eventDefault:${JSON.stringify(opts.defaultMode)},allowToggle:${opts.allowToggle ? 'true' : 'false'},prefersDark:dark}))})();`
