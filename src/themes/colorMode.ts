export const COLOR_MODE_STORAGE_KEY = 'sargamela-color-mode'

export const COLOR_MODES = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
] as const

export type ColorMode = (typeof COLOR_MODES)[number]['value']

export const isColorMode = (v: unknown): v is ColorMode =>
  v === 'system' || v === 'light' || v === 'dark'
