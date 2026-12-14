import { type ColorMode, isColorMode } from './colorMode'
import { parsePastedTheme } from './pasted'
import {
  type Hsl,
  type TokenSet,
  contrastRatio,
  formatHsl,
  parseHex,
  parseTriplet,
  rgbToHsl,
} from './tokens'

export const PRESET_IDS = ['classic', 'emerald', 'royal', 'sunset', 'ocean', 'maroon'] as const
export type PresetId = (typeof PRESET_IDS)[number]
export type ThemeId = PresetId | 'custom' | 'pasted'

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const hsl = (h: number, s: number, l: number) => formatHsl({ h, s, l })
const WHITE = '0 0% 100%'
export const NEAR_BLACK = '222.2 84% 4.9%'

const hexHsl = (hex: string): Hsl => rgbToHsl(parseHex(hex)!)

/** Whichever of white / near-black reads better on the given background. */
const readableOn = (bg: string): string =>
  contrastRatio(bg, WHITE) >= contrastRatio(bg, NEAR_BLACK) ? WHITE : NEAR_BLACK

/** Text on the always-dark hero/footer surface (globals.css --color-dark-surface #050505). */
export const DARK_SURFACE = '0 0% 2%'

/** Moves lightness of `c` in `direction` until contrast with every colour in `against` is >= 4.5. */
export const ensureContrast = (c: Hsl, against: string | string[], direction: 1 | -1): Hsl => {
  const list = Array.isArray(against) ? against : [against]
  const ok = (x: Hsl) => list.every((a) => contrastRatio(formatHsl(x), a) >= 4.5)
  let cur = { ...c }
  for (let i = 0; i < 100 && !ok(cur); i++) {
    cur = { ...cur, l: clamp(cur.l + direction * 1, 0, 100) }
  }
  return cur
}

/** Accent lightened (if needed) so it reads as text on the always-dark hero and footer. */
export const accentOnDark = (accent: string): string => {
  const a = parseTriplet(accent)
  return a ? formatHsl(ensureContrast(a, DARK_SURFACE, 1)) : accent
}

const STATUS_LIGHT = {
  success: '142 70% 30%',
  'success-foreground': '0 0% 100%',
  warning: '34 89% 85%',
  error: '10 100% 86%',
}
const STATUS_DARK = {
  success: '142 55% 42%',
  'success-foreground': '222.2 84% 4.9%',
  warning: '34 51% 25%',
  error: '10 39% 43%',
}
const MEDALS = { gold: '51 100% 50%', silver: '0 0% 75%', bronze: '30 61% 50%' }

type Seeds = { primary: string; accent: string; lightBg: string; darkBg: string }

/** Derives a full light + dark token set from four hex seeds. All outputs meet 4.5:1 text contrast. */
export const deriveTokens = (seeds: Seeds): { light: TokenSet; dark: TokenSet } => {
  const prim = hexHsl(seeds.primary)
  const acc = hexHsl(seeds.accent)
  // keep backgrounds on the right side of the scale so text colours stay readable
  const lbg0 = hexHsl(seeds.lightBg)
  const dbg0 = hexHsl(seeds.darkBg)
  const lbg: Hsl = { ...lbg0, l: Math.max(lbg0.l, 85) }
  const dbg: Hsl = { ...dbg0, l: Math.min(dbg0.l, 18) }

  // ---- light
  const lBg = formatHsl(lbg)
  const lFg = hsl(lbg.h, 40, 6)
  const lCardL = lbg.l > 50 ? lbg.l - 4 : lbg.l + 4
  const lCard = hsl(lbg.h, lbg.s, clamp(lCardL, 0, 100))
  // primary is also used as text on the page: keep it >= 4.5:1 on background and card
  const lPrimary = formatHsl(ensureContrast(prim, [lBg, lCard], -1))
  const lPrimaryFg = readableOn(lPrimary)
  const lSecondary = hsl(lbg.h, Math.min(lbg.s, 40), clamp(lbg.l - 6, 0, 100))
  const lMutedFg = formatHsl(
    ensureContrast({ h: lbg.h, s: 16, l: 46 }, [lBg, lCard, lSecondary], -1),
  )
  const lAccent = formatHsl(acc)
  const lBorder = hsl(lbg.h, Math.min(lbg.s, 12), clamp(lbg.l - 14, 0, 100))
  const light: TokenSet = {
    background: lBg,
    foreground: lFg,
    card: lCard,
    'card-foreground': lFg,
    popover: lBg,
    'popover-foreground': lFg,
    primary: lPrimary,
    'primary-foreground': lPrimaryFg,
    secondary: lSecondary,
    'secondary-foreground': lFg,
    muted: lSecondary,
    'muted-foreground': lMutedFg,
    accent: lAccent,
    'accent-foreground': readableOn(lAccent),
    'accent-on-dark': accentOnDark(lAccent),
    destructive: '0 84.2% 60.2%',
    'destructive-foreground': '210 40% 98%',
    border: lBorder,
    input: lBorder,
    ring: lPrimary,
    ...STATUS_LIGHT,
    header: lPrimary,
    'header-foreground': lPrimaryFg,
    ...MEDALS,
  }

  // ---- dark
  const dBg = formatHsl(dbg)
  const dFg = hsl(dbg.h, 30, 96)
  const dCard = hsl(dbg.h, dbg.s, clamp(dbg.l + 4, 0, 100))
  // primary is also used as text on the page: lighten until >= 4.5:1 on background and card
  // (and on near-black, the foreground used on it)
  const dPrimaryBase: Hsl = { h: prim.h, s: prim.s, l: Math.max(prim.l, 58) }
  const dPrimary = formatHsl(ensureContrast(dPrimaryBase, [dBg, dCard, NEAR_BLACK], 1))
  const dPrimaryFg = readableOn(dPrimary)
  const dSecondary = hsl(dbg.h, Math.min(dbg.s + 10, 30), clamp(dbg.l + 14, 0, 100))
  const dMutedFg = formatHsl(
    ensureContrast({ h: dbg.h, s: 20, l: 65 }, [dBg, dCard, dSecondary], 1),
  )
  const dAccentHsl: Hsl = { h: acc.h, s: acc.s, l: clamp(acc.l, 40, 60) }
  const dAccent = formatHsl(dAccentHsl)
  const dBorder = hsl(dbg.h, Math.min(dbg.s, 12), clamp(dbg.l + 14, 0, 100))
  const dHeader = hsl(prim.h, Math.min(prim.s, 60), clamp(Math.min(prim.l, 28), 12, 28))
  const dark: TokenSet = {
    background: dBg,
    foreground: dFg,
    card: dCard,
    'card-foreground': dFg,
    popover: dCard,
    'popover-foreground': dFg,
    primary: dPrimary,
    'primary-foreground': dPrimaryFg,
    secondary: dSecondary,
    'secondary-foreground': dFg,
    muted: dSecondary,
    'muted-foreground': dMutedFg,
    accent: dAccent,
    'accent-foreground': readableOn(dAccent),
    'accent-on-dark': accentOnDark(dAccent),
    destructive: '0 62.8% 30.6%',
    'destructive-foreground': '210 40% 98%',
    border: dBorder,
    input: dBorder,
    ring: dPrimary,
    ...STATUS_DARK,
    header: dHeader,
    'header-foreground': readableOn(dHeader),
    ...MEDALS,
  }
  return { light, dark }
}

// ---- classic: matches the pre-theming globals.css values, red/gold news accents
const classicBase = deriveTokens({
  primary: '#dc143c',
  accent: '#ffd700',
  lightBg: '#ffffff',
  darkBg: '#000000',
})

// classic keeps today's greys; muted text is nudged (only if needed) to reach 4.5:1 on every surface
const classicMutedLight = formatHsl(
  ensureContrast({ h: 215.4, s: 16.3, l: 46.9 }, ['0 0% 100%', '240 5% 96%', '210 40% 96.1%'], -1),
)
const classicMutedDark = formatHsl(
  ensureContrast({ h: 215, s: 20.2, l: 65.1 }, ['0 0% 0%', '0 0% 4%', '217.2 32.6% 17.5%'], 1),
)

const classicLight: TokenSet = {
  background: '0 0% 100%',
  foreground: '222.2 84% 4.9%',
  card: '240 5% 96%',
  'card-foreground': '222.2 84% 4.9%',
  popover: '0 0% 100%',
  'popover-foreground': '222.2 84% 4.9%',
  primary: classicBase.light.primary,
  'primary-foreground': classicBase.light['primary-foreground'],
  secondary: '210 40% 96.1%',
  'secondary-foreground': '222.2 47.4% 11.2%',
  muted: '210 40% 96.1%',
  'muted-foreground': classicMutedLight,
  accent: '51 100% 50%', // news gold
  'accent-foreground': '222.2 47.4% 11.2%',
  'accent-on-dark': accentOnDark('51 100% 50%'),
  destructive: '0 84.2% 60.2%',
  'destructive-foreground': '210 40% 98%',
  border: '240 6% 80%',
  input: '214.3 31.8% 91.4%',
  ring: '222.2 84% 4.9%',
  ...STATUS_LIGHT,
  header: '0 0% 100%',
  'header-foreground': '222.2 84% 4.9%',
  ...MEDALS,
}

const classicDark: TokenSet = {
  background: '0 0% 0%',
  foreground: '210 40% 98%',
  card: '0 0% 4%',
  'card-foreground': '210 40% 98%',
  popover: '222.2 84% 4.9%',
  'popover-foreground': '210 40% 98%',
  primary: classicBase.dark.primary,
  'primary-foreground': classicBase.dark['primary-foreground'],
  secondary: '217.2 32.6% 17.5%',
  'secondary-foreground': '210 40% 98%',
  muted: '217.2 32.6% 17.5%',
  'muted-foreground': classicMutedDark,
  accent: '51 100% 50%', // news gold
  'accent-foreground': '222.2 47.4% 11.2%',
  'accent-on-dark': accentOnDark('51 100% 50%'),
  destructive: '0 62.8% 30.6%',
  'destructive-foreground': '210 40% 98%',
  border: '0 0% 15%',
  input: '217.2 32.6% 17.5%',
  ring: '212.7 26.8% 83.9%',
  ...STATUS_DARK,
  header: '0 0% 4%',
  'header-foreground': '210 40% 98%',
  ...MEDALS,
}

export const PRESETS: Record<PresetId, { label: string; light: TokenSet; dark: TokenSet }> = {
  classic: { label: 'Classic (red & gold)', light: classicLight, dark: classicDark },
  emerald: {
    label: 'Emerald',
    ...deriveTokens({
      primary: '#047857',
      accent: '#14b8a6',
      lightBg: '#f7fdf9',
      darkBg: '#04100a',
    }),
  },
  royal: {
    label: 'Royal purple',
    ...deriveTokens({
      primary: '#6d28d9',
      accent: '#f59e0b',
      lightBg: '#fbf9ff',
      darkBg: '#0b0714',
    }),
  },
  sunset: {
    label: 'Sunset orange',
    ...deriveTokens({
      primary: '#c2410c',
      accent: '#e11d48',
      lightBg: '#fffaf5',
      darkBg: '#140a04',
    }),
  },
  ocean: {
    label: 'Ocean blue',
    ...deriveTokens({
      primary: '#0369a1',
      accent: '#22d3ee',
      lightBg: '#f5fbff',
      darkBg: '#030c14',
    }),
  },
  maroon: {
    label: 'Maroon & gold',
    ...deriveTokens({
      primary: '#7f1d1d',
      accent: '#ca8a04',
      lightBg: '#fffbf7',
      darkBg: '#120505',
    }),
  },
}

export const THEME_OPTIONS: { label: string; value: ThemeId }[] = [
  ...PRESET_IDS.map((id) => ({ label: PRESETS[id].label, value: id as ThemeId })),
  { label: 'Custom colours', value: 'custom' },
  { label: 'Pasted theme (AI)', value: 'pasted' },
]

export type ThemeSettingsInput =
  | {
      preset?: string | null
      custom?: {
        primary?: string | null
        accent?: string | null
        lightBackground?: string | null
        darkBackground?: string | null
      } | null
      pasted?: unknown
      defaultMode?: string | null
      allowVisitorToggle?: boolean | null
    }
  | null
  | undefined

export type ResolvedTheme = {
  id: ThemeId
  light: TokenSet
  dark: TokenSet
  defaultMode: ColorMode
  allowVisitorToggle: boolean
}

const validHex = (v: unknown, fallback: string): string =>
  typeof v === 'string' && parseHex(v.trim()) ? v.trim() : fallback

export const resolveTheme = (input: ThemeSettingsInput): ResolvedTheme => {
  const defaultMode: ColorMode = isColorMode(input?.defaultMode) ? input.defaultMode : 'light'
  const allowVisitorToggle = input?.allowVisitorToggle ?? true
  const preset = input?.preset

  if (preset === 'custom') {
    const c = input?.custom
    const derived = deriveTokens({
      primary: validHex(c?.primary, '#dc143c'),
      accent: validHex(c?.accent, '#ffd700'),
      lightBg: validHex(c?.lightBackground, '#ffffff'),
      darkBg: validHex(c?.darkBackground, '#000000'),
    })
    return { id: 'custom', ...derived, defaultMode, allowVisitorToggle }
  }

  if (preset === 'pasted') {
    // pasted.ts imports deriveTokens from here; the cycle is safe (only used at call time)
    const parsed = parsePastedTheme(input?.pasted)
    if (parsed.ok) {
      return {
        id: 'pasted',
        light: parsed.theme.light,
        dark: parsed.theme.dark,
        defaultMode,
        allowVisitorToggle,
      }
    }
  }

  const id: PresetId = (PRESET_IDS as readonly string[]).includes(preset ?? '')
    ? (preset as PresetId)
    : 'classic'
  return { id, light: PRESETS[id].light, dark: PRESETS[id].dark, defaultMode, allowVisitorToggle }
}
