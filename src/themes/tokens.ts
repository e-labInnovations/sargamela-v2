export type ThemeTokenName =
  | 'background'
  | 'foreground'
  | 'card'
  | 'card-foreground'
  | 'popover'
  | 'popover-foreground'
  | 'primary'
  | 'primary-foreground'
  | 'secondary'
  | 'secondary-foreground'
  | 'muted'
  | 'muted-foreground'
  | 'accent'
  | 'accent-foreground'
  | 'accent-on-dark'
  | 'destructive'
  | 'destructive-foreground'
  | 'border'
  | 'input'
  | 'ring'
  | 'success'
  | 'success-foreground'
  | 'warning'
  | 'error'
  | 'header'
  | 'header-foreground'
  | 'gold'
  | 'silver'
  | 'bronze'

/** Values are HSL triplets "H S% L%". */
export type TokenSet = Record<ThemeTokenName, string>

export const TOKEN_NAMES: ThemeTokenName[] = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'accent-on-dark',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'success',
  'success-foreground',
  'warning',
  'error',
  'header',
  'header-foreground',
  'gold',
  'silver',
  'bronze',
]

export type Rgb = { r: number; g: number; b: number }
export type Hsl = { h: number; s: number; l: number }

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const TRIPLET_RE = /^(\d{1,3}(?:\.\d+)?) (\d{1,3}(?:\.\d+)?)% (\d{1,3}(?:\.\d+)?)%$/

export const parseHex = (s: string): Rgb | null => {
  if (typeof s !== 'string' || !HEX_RE.test(s)) return null
  let h = s.slice(1)
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  }
}

export const rgbToHsl = ({ r, g, b }: Rgb): Hsl => {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l: l * 100 }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s: s * 100, l: l * 100 }
}

export const hslToRgb = ({ h, s, l }: Hsl): Rgb => {
  const sn = s / 100
  const ln = l / 100
  const c = (1 - Math.abs(2 * ln - 1)) * sn
  const hp = (((h % 360) + 360) % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let rgb: [number, number, number] = [0, 0, 0]
  if (hp < 1) rgb = [c, x, 0]
  else if (hp < 2) rgb = [x, c, 0]
  else if (hp < 3) rgb = [0, c, x]
  else if (hp < 4) rgb = [0, x, c]
  else if (hp < 5) rgb = [x, 0, c]
  else rgb = [c, 0, x]
  const m = ln - c / 2
  return {
    r: Math.round((rgb[0] + m) * 255),
    g: Math.round((rgb[1] + m) * 255),
    b: Math.round((rgb[2] + m) * 255),
  }
}

const num = (n: number): string => String(Math.round(n * 10) / 10)

export const formatHsl = ({ h, s, l }: Hsl): string => `${num(h)} ${num(s)}% ${num(l)}%`

export const parseTriplet = (t: string): Hsl | null => {
  const m = typeof t === 'string' ? TRIPLET_RE.exec(t) : null
  if (!m) return null
  const h = Number(m[1])
  const s = Number(m[2])
  const l = Number(m[3])
  if (h > 360 || s > 100 || l > 100) return null
  return { h, s, l }
}

export const isTriplet = (t: unknown): t is string =>
  typeof t === 'string' && parseTriplet(t) !== null

export const hexToHslTriplet = (hex: string): string | null => {
  const rgb = parseHex(hex)
  return rgb ? formatHsl(rgbToHsl(rgb)) : null
}

const luminance = ({ r, g, b }: Rgb): number => {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** WCAG contrast ratio between two HSL triplets. */
export const contrastRatio = (a: string, b: string): number => {
  const ha = parseTriplet(a)
  const hb = parseTriplet(b)
  if (!ha || !hb) return 1
  const la = luminance(hslToRgb(ha))
  const lb = luminance(hslToRgb(hb))
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
