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
  ['accent-foreground/accent', t['accent-foreground'], t.accent],
  ['success-foreground/success', t['success-foreground'], t.success],
]

const DARK_SURFACE = '0 0% 2%'
const MEDAL_TEXT = '222.2 84% 4.9%'

const expectContrast = (t: TokenSet, label: string) => {
  for (const [name, fg, bg] of pairs(t)) {
    expect(contrastRatio(fg, bg), `${label} ${name}`).toBeGreaterThanOrEqual(4.5)
  }
}

/** Text-on-page checks added in the final review: primary text, muted text, accent on the dark hero. */
const expectPageText = (t: TokenSet, label: string) => {
  for (const bg of ['background', 'card'] as const) {
    expect(contrastRatio(t.primary, t[bg]), `${label} primary/${bg}`).toBeGreaterThanOrEqual(4.5)
  }
  for (const bg of ['background', 'card', 'muted'] as const) {
    expect(
      contrastRatio(t['muted-foreground'], t[bg]),
      `${label} muted-fg/${bg}`,
    ).toBeGreaterThanOrEqual(4.5)
  }
  expect(
    contrastRatio(t['accent-on-dark'], DARK_SURFACE),
    `${label} accent-on-dark`,
  ).toBeGreaterThanOrEqual(4.5)
  for (const m of ['gold', 'silver', 'bronze'] as const) {
    expect(contrastRatio(MEDAL_TEXT, t[m]), `${label} ${m}`).toBeGreaterThanOrEqual(4.5)
  }
  expect(
    contrastRatio(t['primary-foreground'], t.primary),
    `${label} primary-fg`,
  ).toBeGreaterThanOrEqual(4.5)
}

describe('theme presets', () => {
  it.each(PRESET_IDS)('%s meets contrast in light and dark', (id) => {
    expectContrast(PRESETS[id].light, `${id} light`)
    expectContrast(PRESETS[id].dark, `${id} dark`)
  })

  it.each(PRESET_IDS)('%s keeps primary, muted and accent-on-dark text readable', (id) => {
    expectPageText(PRESETS[id].light, `${id} light`)
    expectPageText(PRESETS[id].dark, `${id} dark`)
  })

  it.each(PRESET_IDS)('%s success is green in light and dark', (id) => {
    for (const set of [PRESETS[id].light, PRESETS[id].dark]) {
      const [h] = set.success.split(' ').map(parseFloat)
      expect(h).toBeGreaterThanOrEqual(100)
      expect(h).toBeLessThanOrEqual(160)
    }
  })

  it('classic light keeps today background/foreground', () => {
    expect(PRESETS.classic.light.background).toBe('0 0% 100%')
    expect(PRESETS.classic.light.foreground).toBe('222.2 84% 4.9%')
    expect(PRESETS.classic.light.border).toBe('240 6% 80%')
  })

  it('exposes options and colour mode constants', () => {
    expect(THEME_OPTIONS.map((o) => o.value)).toEqual([...PRESET_IDS, 'custom', 'pasted'])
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

  it('custom primary stays readable as text on the page (yellow, very dark)', () => {
    for (const primary of ['#ffd700', '#ffff00', '#ffffff', '#000011', '#000000', '#7f7f7f']) {
      for (const bg of ['#ffffff', '#ffe4e4', '#222222', '#ffff00', '#000000']) {
        const r = resolveTheme({
          preset: 'custom',
          custom: { primary, accent: '#101010', lightBackground: bg, darkBackground: bg },
        })
        expectContrast(r.light, `${primary}/${bg} light`)
        expectContrast(r.dark, `${primary}/${bg} dark`)
        expectPageText(r.light, `${primary}/${bg} light`)
        expectPageText(r.dark, `${primary}/${bg} dark`)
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

describe('buildThemePrompt', () => {
  it('names every token, the JSON shape, contrast and the inputs', async () => {
    const { buildThemePrompt } = await import('@/themes/prompt')
    const { TOKEN_NAMES } = await import('@/themes/tokens')
    const p = buildThemePrompt({ description: 'green and gold, calm', festName: 'Sargamela 2026' })
    for (const t of TOKEN_NAMES) expect(p).toContain(t)
    expect(p).toContain('"light"')
    expect(p).toContain('"dark"')
    expect(p).toContain('"name"')
    expect(p).toContain('4.5')
    expect(p).toMatch(/primary on background/)
    expect(p).toMatch(/primary on card/)
    expect(p).toContain('green and gold, calm')
    expect(p).toContain('Sargamela 2026')
    expect(buildThemePrompt({})).not.toContain('undefined')
  })
})

describe('parsePastedTheme', () => {
  it('derives a readable green success when none is given, and fixes a bad success-foreground', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme({
      name: 'x',
      light: { primary: '#6d28d9', background: '#ffffff' },
      dark: {
        primary: '#a78bfa',
        background: '#0b0714',
        success: '#22c55e',
        'success-foreground': '#25c75f',
      },
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    for (const set of [r.theme.light, r.theme.dark]) {
      expectContrast(set, 'pasted')
      const h = parseFloat(set.success.split(' ')[0]!)
      expect(h).toBeGreaterThanOrEqual(100)
      expect(h).toBeLessThanOrEqual(160)
    }
  })

  const full = () => {
    const t = PRESETS.emerald
    const hexOf = (set: TokenSet) => set
    return { name: 'Kerala Green', light: hexOf(t.light), dark: hexOf(t.dark) }
  }

  it('accepts fenced JSON surrounded by prose', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const text = `Sure! Here is your theme:\n\n\`\`\`json\n${JSON.stringify(full())}\n\`\`\`\n\nEnjoy {really}.`
    const r = parsePastedTheme(text)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.theme.name).toBe('Kerala Green')
  })

  it('rejects non-JSON', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme('not json')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.length).toBeGreaterThan(0)
  })

  it('accepts #abc and HSL triplets', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme({
      name: 'x',
      light: { background: '#ABC', foreground: '222 47% 11%', primary: '#047857' },
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.theme.light.background).toBe(hexToHslTriplet('#aabbcc'))
      expect(r.theme.light.foreground).toBe('222 47% 11%')
    }
  })

  it('never emits raw junk colours', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const { isTriplet, TOKEN_NAMES } = await import('@/themes/tokens')
    const r = parsePastedTheme({ light: { background: 'red;}', primary: '#047857' } })
    if (r.ok) {
      for (const n of TOKEN_NAMES) {
        expect(isTriplet(r.theme.light[n])).toBe(true)
        expect(isTriplet(r.theme.dark[n])).toBe(true)
      }
      expect(JSON.stringify(r.theme)).not.toContain('red;}')
      expect(r.warnings.length).toBeGreaterThan(0)
    } else {
      expect(r.errors.length).toBeGreaterThan(0)
    }
    const bad = parsePastedTheme({ light: { background: 'red;}', primary: 'x' } })
    expect(bad.ok).toBe(false)
  })

  it('derives a missing dark mode with a warning and warns on unknown tokens', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme({ light: { ...full().light, sparkle: '#fff' } })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.warnings.join(' ')).toMatch(/dark/i)
      expect(r.warnings.join(' ')).toMatch(/sparkle/)
      expectContrast(r.theme.dark, 'derived dark')
    }
  })

  it('adjusts low-contrast text and lists the fix', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const f = full()
    f.light = { ...f.light, foreground: '0 0% 90%' }
    const r = parsePastedTheme(f)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.fixes.join(' ')).toMatch(/foreground/)
      expectContrast(r.theme.light, 'fixed light')
    }
  })

  it('resolves as a pasted theme and falls back to classic on garbage', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme(full())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const t = resolveTheme({ preset: 'pasted', pasted: r.theme })
    expect(t.id).toBe('pasted')
    expect(buildThemeCss(t)).toContain("[data-fest-theme='pasted']")
    expect(THEME_OPTIONS.some((o) => o.value === 'pasted')).toBe(true)
    expect(resolveTheme({ preset: 'pasted', pasted: 'junk' }).id).toBe('classic')
    expect(resolveTheme({ preset: 'pasted' }).id).toBe('classic')
  })

  it('fixes a low-contrast pasted primary in both modes and reports it', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme({
      name: 'y',
      light: { background: '#ffffff', primary: '#ffd700' },
      dark: { background: '#0b0714', primary: '#1a0f33' },
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expectContrast(r.theme.light, 'pasted light')
    expectContrast(r.theme.dark, 'pasted dark')
    expectPageText(r.theme.light, 'pasted light')
    expectPageText(r.theme.dark, 'pasted dark')
    expect(r.fixes.join(' ')).toMatch(/light primary/)
    expect(r.fixes.join(' ')).toMatch(/dark primary/)
  })

  it('fixes pasted medals, accent-on-dark and clamps a red success to green', async () => {
    const { parsePastedTheme } = await import('@/themes/pasted')
    const r = parsePastedTheme({
      name: 'z',
      light: {
        background: '#ffffff',
        primary: '#6d28d9',
        accent: '#1a1a80',
        'accent-on-dark': '#1a1a80',
        gold: '#665500',
        silver: '#222222',
        bronze: '#331a00',
        success: '#dc2626',
      },
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    for (const set of [r.theme.light, r.theme.dark]) {
      expectPageText(set, 'pasted')
      expectContrast(set, 'pasted')
      const h = parseFloat(set.success.split(' ')[0]!)
      expect(h).toBeGreaterThanOrEqual(100)
      expect(h).toBeLessThanOrEqual(160)
    }
    const fixes = r.fixes.join(' ')
    expect(fixes).toMatch(/gold/)
    expect(fixes).toMatch(/success/)
    expect(fixes).toMatch(/accent-on-dark/)
  })
})
