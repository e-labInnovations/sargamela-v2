import { describe, expect, it } from 'vitest'

import { buildThemeCss } from '@/themes/buildThemeCss'
import {
  buildInitScript,
  COLOR_MODE_STORAGE_KEY,
  COLOR_MODES,
  pickInitialMode,
  type ColorMode,
} from '@/themes/colorMode'
import { PRESET_IDS, PRESETS, THEME_OPTIONS, resolveTheme } from '@/themes/presets'
import { contrastRatio, hexToHslTriplet, parseHex, type TokenSet } from '@/themes/tokens'

const pairs = (t: TokenSet): [string, string, string][] => [
  ['foreground/background', t.foreground, t.background],
  ['card-foreground/card', t['card-foreground'], t.card],
  ['primary-foreground/primary', t['primary-foreground'], t.primary],
  ['muted-foreground/background', t['muted-foreground'], t.background],
]

const expectContrast = (t: TokenSet, label: string) => {
  for (const [name, fg, bg] of pairs(t)) {
    expect(contrastRatio(fg, bg), `${label} ${name}`).toBeGreaterThanOrEqual(4.5)
  }
}

describe('theme presets', () => {
  it.each(PRESET_IDS)('%s meets contrast in light and dark', (id) => {
    expectContrast(PRESETS[id].light, `${id} light`)
    expectContrast(PRESETS[id].dark, `${id} dark`)
  })

  it('classic light keeps today background/foreground', () => {
    expect(PRESETS.classic.light.background).toBe('0 0% 100%')
    expect(PRESETS.classic.light.foreground).toBe('222.2 84% 4.9%')
    expect(PRESETS.classic.light.border).toBe('240 6% 80%')
  })

  it('exposes options and colour mode constants', () => {
    expect(THEME_OPTIONS.map((o) => o.value)).toEqual([...PRESET_IDS, 'custom'])
    expect(COLOR_MODES.map((m) => m.value)).toEqual(['system', 'light', 'dark'])
    expect(COLOR_MODE_STORAGE_KEY).toBe('sargamela-color-mode')
  })
})

describe('resolveTheme', () => {
  it('defaults to classic / light / toggle on', () => {
    for (const input of [null, undefined, {}]) {
      const r = resolveTheme(input)
      expect(r.id).toBe('classic')
      expect(r.defaultMode).toBe('light')
      expect(r.allowVisitorToggle).toBe(true)
    }
  })

  it('unknown preset and mode fall back', () => {
    const r = resolveTheme({ preset: 'nope', defaultMode: 'purple' })
    expect(r.id).toBe('classic')
    expect(r.defaultMode).toBe('light')
  })

  it('respects mode and toggle', () => {
    const r = resolveTheme({ preset: 'emerald', defaultMode: 'dark', allowVisitorToggle: false })
    expect(r.id).toBe('emerald')
    expect(r.defaultMode).toBe('dark')
    expect(r.allowVisitorToggle).toBe(false)
  })

  it('builds a custom theme from hex with readable foregrounds', () => {
    const r = resolveTheme({ preset: 'custom', custom: { primary: '#0f766e' } })
    expect(r.id).toBe('custom')
    expect(r.light.primary).toBe(hexToHslTriplet('#0f766e'))
    expect(contrastRatio(r.light['primary-foreground'], r.light.primary)).toBeGreaterThanOrEqual(
      4.5,
    )
    expectContrast(r.light, 'custom light')
    expectContrast(r.dark, 'custom dark')
  })

  it('custom output meets contrast for awkward colours', () => {
    for (const primary of ['#ffff00', '#000000', '#ffffff', '#7f7f7f']) {
      for (const bg of ['#ffffff', '#ffe4e4', '#222222', '#ffff00']) {
        const r = resolveTheme({
          preset: 'custom',
          custom: { primary, accent: primary, lightBackground: bg, darkBackground: bg },
        })
        expectContrast(r.light, `${primary}/${bg} light`)
        expectContrast(r.dark, `${primary}/${bg} dark`)
      }
    }
  })

  it('garbage hex falls back to classic values', () => {
    const r = resolveTheme({
      preset: 'custom',
      custom: {
        primary: 'red;}body{x',
        accent: '',
        lightBackground: 'javascript:1',
        darkBackground: null,
      },
    })
    expect(r.light.primary).toBe(resolveTheme({ preset: 'custom' }).light.primary)
    expect(r.light.primary).toBe(PRESETS.classic.light.primary)
  })
})

describe('buildThemeCss', () => {
  it('emits light and dark scoped rules', () => {
    const css = buildThemeCss(resolveTheme({ preset: 'custom', custom: { primary: '#0f766e' } }))
    expect(css).toContain("[data-fest-theme='custom']{")
    expect(css).toContain("[data-fest-theme='custom'][data-theme='dark']{")
    expect(css).toContain(`--primary:${hexToHslTriplet('#0f766e')};`)
  })

  it('never emits injected values', () => {
    const theme = resolveTheme({ preset: 'custom', custom: { primary: 'red;}body{x' } })
    theme.light.primary = 'red;}body{background:url(x)'
    const css = buildThemeCss(theme)
    expect(css).not.toContain('body')
    expect(css).not.toContain('url(')
    expect(css).not.toContain('--primary:red')
  })

  it('only emits valid HSL values', () => {
    const css = buildThemeCss(resolveTheme({ preset: 'ocean' }))
    for (const m of css.matchAll(/--[a-z-]+:([^;]+);/g)) {
      expect(m[1]).toMatch(/^\d+(\.\d+)? \d+(\.\d+)?% \d+(\.\d+)?%$/)
    }
  })
})

describe('hex parsing', () => {
  it('expands short hex', () => {
    expect(parseHex('#abc')).toEqual(parseHex('#aabbcc'))
    expect(parseHex('#ABC')).toEqual({ r: 170, g: 187, b: 204 })
  })
  it('rejects invalid input', () => {
    for (const bad of ['abc', '#abcd', '#gggggg', 'red', '', '#aabbcc;']) {
      expect(parseHex(bad)).toBeNull()
    }
  })
})

describe('pickInitialMode and init script', () => {
  const base = { stored: null, eventDefault: 'light', allowToggle: true, prefersDark: false }

  it('stored dark + toggle on -> dark', () => {
    expect(pickInitialMode({ ...base, stored: 'dark' })).toBe('dark')
  })
  it('stored dark + toggle off -> event default', () => {
    expect(pickInitialMode({ ...base, stored: 'dark', allowToggle: false })).toBe('light')
    expect(
      pickInitialMode({ ...base, stored: 'light', allowToggle: false, eventDefault: 'dark' }),
    ).toBe('dark')
  })
  it('system default follows prefersDark', () => {
    expect(pickInitialMode({ ...base, eventDefault: 'system', prefersDark: true })).toBe('dark')
    expect(pickInitialMode({ ...base, eventDefault: 'system', prefersDark: false })).toBe('light')
  })
  it('invalid stored value -> default', () => {
    expect(pickInitialMode({ ...base, stored: 'purple', eventDefault: 'dark' })).toBe('dark')
    expect(pickInitialMode({ ...base, stored: 'system' })).toBe('light')
  })

  const run = (
    opts: { defaultMode: ColorMode; allowToggle: boolean },
    stored: string | null,
    dark = false,
  ) => {
    const attrs: Record<string, string> = {}
    const win = {
      localStorage: { getItem: (k: string) => (k === COLOR_MODE_STORAGE_KEY ? stored : null) },
      matchMedia: () => ({ matches: dark }),
    }
    const doc = { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } }
    new Function('window', 'document', buildInitScript(opts))(win, doc)
    return attrs['data-theme']
  }
  it('inline script agrees with pickInitialMode', () => {
    for (const defaultMode of ['light', 'dark', 'system'] as const)
      for (const allowToggle of [true, false])
        for (const stored of [null, 'light', 'dark', 'junk'])
          for (const dark of [true, false])
            expect(run({ defaultMode, allowToggle }, stored, dark)).toBe(
              pickInitialMode({
                stored,
                eventDefault: defaultMode,
                allowToggle,
                prefersDark: dark,
              }),
            )
  })
})
