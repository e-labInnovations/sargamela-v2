import type { ResolvedTheme } from './presets'
import { type TokenSet, TOKEN_NAMES, isTriplet } from './tokens'

const ID_RE = /^[a-z]+$/

const declarations = (set: TokenSet): string =>
  TOKEN_NAMES.filter((name) => isTriplet(set[name]))
    .map((name) => `--${name}:${set[name]};`)
    .join('')

/** Scoped CSS for the resolved theme. Only validated HSL triplets and a safe id are ever emitted. */
export const buildThemeCss = (theme: ResolvedTheme): string => {
  if (!ID_RE.test(theme.id)) return ''
  const sel = `[data-fest-theme='${theme.id}']`
  return `${sel}{${declarations(theme.light)}}${sel}[data-theme='dark']{${declarations(theme.dark)}}`
}
