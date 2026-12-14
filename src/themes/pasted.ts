import { DARK_SURFACE, NEAR_BLACK, accentOnDark, deriveTokens, ensureContrast } from './presets'
import {
  type Hsl,
  type ThemeTokenName,
  type TokenSet,
  TOKEN_NAMES,
  contrastRatio,
  formatHsl,
  hexToHslTriplet,
  parseTriplet,
} from './tokens'

export type PastedTheme = { name: string; light: TokenSet; dark: TokenSet }

export type ParsePastedResult =
  | { ok: true; theme: PastedTheme; fixes: string[]; warnings: string[] }
  | { ok: false; errors: string[] }

const MAX_TEXT = 200_000

/** Returns the first balanced {...} block (string-aware), or null. */
const extractObject = (text: string): string | null => {
  const start = text.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  return null
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Hex (#rgb / #rrggbb) or "H S% L%" to a normalised triplet; null otherwise. */
const toTriplet = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim()
  const fromHex = hexToHslTriplet(s)
  if (fromHex) return fromHex
  const t = parseTriplet(s)
  return t ? formatHsl(t) : null
}

const tripletToHex = (t: string): string => {
  const h = parseTriplet(t)!
  const c = (1 - Math.abs((2 * h.l) / 100 - 1)) * (h.s / 100)
  const hp = (h.h % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  const [r1, g1, b1] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x]
  const m = h.l / 100 - c / 2
  const hex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${hex(r1)}${hex(g1)}${hex(b1)}`
}

const READABLE_PAIRS: [ThemeTokenName, ThemeTokenName][] = [
  ['foreground', 'background'],
  ['card-foreground', 'card'],
  ['popover-foreground', 'popover'],
  ['primary-foreground', 'primary'],
  ['secondary-foreground', 'secondary'],
  ['muted-foreground', 'background'],
  ['accent-foreground', 'accent'],
  ['success-foreground', 'success'],
  ['header-foreground', 'header'],
]

/** Shifts the lightness of `fg` away from `bg` until contrast is >= 4.5 (keeps hue). */
const fixForeground = (fg: string, bg: string): string => {
  const f = parseTriplet(fg)!
  const b = parseTriplet(bg)!
  const first = b.l > 50 ? -1 : 1
  for (const dir of [first, -first]) {
    let cur: Hsl = { ...f }
    for (let i = 0; i < 100 && contrastRatio(formatHsl(cur), bg) < 4.5; i++) {
      cur = { ...cur, l: Math.min(100, Math.max(0, cur.l + dir)) }
    }
    if (contrastRatio(formatHsl(cur), bg) >= 4.5) return formatHsl(cur)
  }
  return contrastRatio('0 0% 0%', bg) >= contrastRatio('0 0% 100%', bg) ? '0 0% 0%' : '0 0% 100%'
}

const GREEN_MIN = 100
const GREEN_MAX = 160
const MEDALS: ThemeTokenName[] = ['gold', 'silver', 'bronze']

const parseMode = (
  mode: 'light' | 'dark',
  raw: unknown,
  warnings: string[],
): Partial<Record<ThemeTokenName, string>> | null => {
  if (raw === undefined || raw === null) return null
  if (!isRecord(raw)) {
    warnings.push(`"${mode}" is not an object; it was ignored.`)
    return null
  }
  const out: Partial<Record<ThemeTokenName, string>> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!(TOKEN_NAMES as string[]).includes(key)) {
      warnings.push(`Unknown token "${key}" in ${mode} was ignored.`)
      continue
    }
    const t = toTriplet(value)
    if (t) out[key as ThemeTokenName] = t
    else warnings.push(`${mode}.${key} is not a valid colour and was replaced with a derived one.`)
  }
  return out
}

/** Parses an LLM reply (string with optional fences/prose) or stored JSON into a validated theme. */
export const parsePastedTheme = (input: unknown): ParsePastedResult => {
  let data: unknown = input
  if (typeof input === 'string') {
    if (input.length > MAX_TEXT) return { ok: false, errors: ['The pasted text is too long.'] }
    const block = extractObject(input.replace(/```[a-zA-Z]*/g, ''))
    if (!block) return { ok: false, errors: ['No JSON object found in the pasted text.'] }
    try {
      data = JSON.parse(block)
    } catch (e) {
      return { ok: false, errors: [`The JSON could not be read: ${(e as Error).message}`] }
    }
  }
  if (!isRecord(data)) return { ok: false, errors: ['Expected a JSON object.'] }

  const warnings: string[] = []
  const fixes: string[] = []
  for (const key of Object.keys(data)) {
    if (!['name', 'light', 'dark'].includes(key)) warnings.push(`Unknown key "${key}" was ignored.`)
  }
  const name =
    typeof data.name === 'string' && data.name.trim()
      ? data.name.trim().slice(0, 60)
      : (warnings.push('No theme name given; using "Pasted theme".'), 'Pasted theme')

  const light = parseMode('light', data.light, warnings)
  if (!light || (!light.background && !light.primary)) {
    return {
      ok: false,
      errors: ['The light theme needs at least a usable "background" or "primary" colour.'],
    }
  }
  let dark = parseMode('dark', data.dark, warnings)
  if (dark && !dark.background && !dark.primary) dark = null

  const lPrimary = light.primary ?? '347 87% 44%'
  const lBg = light.background ?? '0 0% 100%'
  const lAccent = light.accent ?? lPrimary
  const dPrimary = dark?.primary ?? lPrimary
  const dBg = dark?.background ?? '240 20% 5%'
  const base = deriveTokens({
    primary: tripletToHex(lPrimary),
    accent: tripletToHex(dark?.accent ?? lAccent),
    lightBg: tripletToHex(lBg),
    darkBg: tripletToHex(dBg),
  })
  const darkBase = deriveTokens({
    primary: tripletToHex(dPrimary),
    accent: tripletToHex(dark?.accent ?? lAccent),
    lightBg: tripletToHex(lBg),
    darkBg: tripletToHex(dBg),
  }).dark

  if (!dark) warnings.push('No usable "dark" theme given; it was derived from the light colours.')

  const assemble = (
    mode: 'light' | 'dark',
    given: Partial<Record<ThemeTokenName, string>> | null,
    derived: TokenSet,
  ): TokenSet => {
    const missing: string[] = []
    const set = {} as TokenSet
    for (const n of TOKEN_NAMES) {
      const v = given?.[n]
      if (v) set[n] = v
      else {
        set[n] = derived[n]
        missing.push(n)
      }
    }
    const missingShown = missing.filter((n) => n !== 'accent-on-dark')
    if (given && missingShown.length) {
      warnings.push(`Missing ${mode} tokens were derived: ${missingShown.join(', ')}.`)
    }
    const fix = (name: ThemeTokenName, after: string, why: string) => {
      fixes.push(`${mode} ${name} adjusted (${set[name]} to ${after}) ${why}`)
      set[name] = after
    }
    // success is the first-place green: keep the hue in the green range
    const succ = parseTriplet(set.success)!
    if (succ.h < GREEN_MIN || succ.h > GREEN_MAX) {
      const h = succ.h < GREEN_MIN ? GREEN_MIN : GREEN_MAX
      fix(
        'success',
        formatHsl({ ...succ, h: succ.s < 20 ? 142 : h, s: Math.max(succ.s, 40) }),
        'to stay green.',
      )
    }
    // primary is used as text on the page: it must read on background and card
    const prim = parseTriplet(set.primary)!
    const primFixed = ensureContrast(prim, [set.background, set.card], mode === 'light' ? -1 : 1)
    if (formatHsl(primFixed) !== formatHsl(prim)) {
      fix('primary', formatHsl(primFixed), 'to reach 4.5:1 on background and card.')
    }
    // medal colours carry dark text
    for (const m of MEDALS) {
      const c = parseTriplet(set[m])!
      const lifted = ensureContrast(c, NEAR_BLACK, 1)
      if (formatHsl(lifted) !== formatHsl(c)) {
        fix(m, formatHsl(lifted), 'to reach 4.5:1 with the dark medal text.')
      }
    }
    // muted text sits on background, card and muted areas
    for (const bgName of ['card', 'muted'] as const) {
      if (contrastRatio(set['muted-foreground'], set[bgName]) < 4.5) {
        const m = parseTriplet(set['muted-foreground'])!
        const after = ensureContrast(
          m,
          [set.background, set.card, set.muted],
          parseTriplet(set.background)!.l > 50 ? -1 : 1,
        )
        fix('muted-foreground', formatHsl(after), 'to reach 4.5:1 on card and muted.')
        break
      }
    }
    if (!given?.['accent-on-dark']) set['accent-on-dark'] = accentOnDark(set.accent)
    else if (contrastRatio(set['accent-on-dark'], DARK_SURFACE) < 4.5) {
      fix(
        'accent-on-dark',
        formatHsl(ensureContrast(parseTriplet(set['accent-on-dark'])!, DARK_SURFACE, 1)),
        'to reach 4.5:1 on the dark hero.',
      )
    }
    for (const [fgName, bgName] of READABLE_PAIRS) {
      if (contrastRatio(set[fgName], set[bgName]) < 4.5) {
        const before = set[fgName]
        set[fgName] = fixForeground(before, set[bgName])
        fixes.push(
          `${mode} ${fgName} adjusted (${before} to ${set[fgName]}) to reach 4.5:1 on ${bgName}.`,
        )
      }
    }
    return set
  }

  return {
    ok: true,
    theme: {
      name,
      light: assemble('light', light, base.light),
      dark: assemble('dark', dark, darkBase),
    },
    fixes,
    warnings,
  }
}
