import React from 'react'

import { type PastedTheme } from '@/themes/pasted'
import { TOKEN_NAMES, type TokenSet } from '@/themes/tokens'

const vars = (set: TokenSet): React.CSSProperties => {
  const style: Record<string, string> = {}
  for (const n of TOKEN_NAMES) style[`--${n}`] = set[n]
  return style as React.CSSProperties
}

const c = (name: string) => `hsl(var(--${name}))`

const Mock: React.FC<{ label: string; set: TokenSet; festName: string }> = ({
  label,
  set,
  festName,
}) => (
  <div style={{ flex: '1 1 280px', minWidth: 0 }}>
    <div style={{ fontSize: 12, marginBottom: 4, opacity: 0.7 }}>{label}</div>
    <div
      style={{
        ...vars(set),
        background: c('background'),
        color: c('foreground'),
        border: `1px solid ${c('border')}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          background: c('header'),
          color: c('header-foreground'),
          padding: '8px 12px',
          fontWeight: 700,
        }}
      >
        {festName}
      </div>
      <div style={{ padding: 12, display: 'grid', gap: 10 }}>
        <div
          style={{
            background: c('card'),
            color: c('card-foreground'),
            border: `1px solid ${c('border')}`,
            borderRadius: 6,
            padding: 10,
          }}
        >
          <div style={{ fontWeight: 600 }}>Latest news</div>
          <div style={{ color: c('muted-foreground'), marginTop: 2 }}>
            Muted caption text under the headline.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <span
              style={{
                background: c('primary'),
                color: c('primary-foreground'),
                borderRadius: 4,
                padding: '3px 10px',
              }}
            >
              Primary
            </span>
            <span
              style={{
                background: c('secondary'),
                color: c('secondary-foreground'),
                borderRadius: 4,
                padding: '3px 10px',
              }}
            >
              Secondary
            </span>
            <span
              style={{
                background: c('accent'),
                color: c('accent-foreground'),
                borderRadius: 4,
                padding: '3px 10px',
              }}
            >
              Accent
            </span>
          </div>
        </div>
        {(['gold', 'silver', 'bronze'] as const).map((medal, i) => (
          <div
            key={medal}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: i % 2 ? c('muted') : c('card'),
              border: `1px solid ${c('border')}`,
              borderRadius: 4,
              padding: '4px 8px',
            }}
          >
            <span
              style={{
                width: 16,
                height: 16,
                borderRadius: '50%',
                background: c(medal),
                display: 'inline-block',
              }}
            />
            <span style={{ flex: 1 }}>Team {i + 1}</span>
            <strong>{[98, 91, 87][i]}</strong>
          </div>
        ))}
      </div>
    </div>
  </div>
)

/** Side-by-side light and dark mock using inline CSS variables (no site CSS needed). */
export const ThemePreview: React.FC<{ theme: PastedTheme; festName: string }> = ({
  theme,
  festName,
}) => (
  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
    <Mock label="Light" set={theme.light} festName={festName} />
    <Mock label="Dark" set={theme.dark} festName={festName} />
  </div>
)
