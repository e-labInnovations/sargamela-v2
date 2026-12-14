'use client'

import { Button, toast, useField, useFormFields } from '@payloadcms/ui'
import React, { useMemo, useState } from 'react'

import { parsePastedTheme } from '@/themes/pasted'
import { buildThemePrompt } from '@/themes/prompt'

import { ThemePreview } from './ThemePreview'

const box: React.CSSProperties = {
  border: '1px solid var(--theme-elevation-150)',
  borderRadius: 'var(--style-radius-m, 4px)',
  padding: 'var(--base)',
  marginBottom: 'var(--base)',
  display: 'grid',
  gap: 12,
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: 8,
  font: 'inherit',
  background: 'var(--theme-input-bg, var(--theme-elevation-0))',
  color: 'var(--theme-text)',
  border: '1px solid var(--theme-elevation-150)',
  borderRadius: 4,
}

/** Admin helper: build an LLM prompt, paste the reply, preview it and apply it as the event theme. */
export const ThemePromptHelper: React.FC = () => {
  const festName = useFormFields(([fields]) => fields.festName?.value) as string | undefined
  const { value: stored, setValue: setPasted } = useField<unknown>({ path: 'theme.pasted' })
  const { setValue: setPreset } = useField<string>({ path: 'theme.preset' })

  const [description, setDescription] = useState('')
  const [reply, setReply] = useState('')
  const [parsedFor, setParsedFor] = useState<string | null>(null)
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null)

  const prompt = useMemo(
    () => buildThemePrompt({ description, festName: festName ?? undefined }),
    [description, festName],
  )
  const result = useMemo(
    () => (parsedFor !== null ? parsePastedTheme(parsedFor) : null),
    [parsedFor],
  )

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setFallbackPrompt(null)
      toast.success('Prompt copied. Paste it into ChatGPT or another AI.')
    } catch {
      setFallbackPrompt(prompt)
      toast.info('Copy it from the box below.')
    }
  }

  const use = () => {
    if (!result?.ok) return
    setPasted(result.theme)
    setPreset('pasted')
    toast.success('Theme applied. Save the document to publish it.')
  }

  const storedName =
    stored && typeof stored === 'object' ? (stored as { name?: string }).name : undefined

  return (
    <div style={box} data-testid="theme-prompt-helper">
      <div>
        <strong>Make a theme with AI</strong>
        <div style={{ opacity: 0.7, fontSize: 13 }}>
          Copy the prompt, send it to ChatGPT or a similar AI, paste its reply below and preview it.
          {storedName ? ` Currently stored: "${storedName}".` : ''}
        </div>
      </div>

      <label style={{ display: 'grid', gap: 4 }}>
        <span>Describe the style you want (optional)</span>
        <input
          style={inputStyle}
          value={description}
          placeholder="e.g. green and gold, Kerala festival, calm"
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>

      <div>
        <Button buttonStyle="secondary" size="small" type="button" onClick={copy}>
          Copy prompt
        </Button>
      </div>
      {fallbackPrompt !== null && (
        <textarea
          readOnly
          rows={8}
          style={inputStyle}
          value={fallbackPrompt}
          aria-label="Prompt to copy"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}

      <label style={{ display: 'grid', gap: 4 }}>
        <span>Paste the AI response</span>
        <textarea
          rows={8}
          style={{ ...inputStyle, fontFamily: 'monospace' }}
          value={reply}
          placeholder='{"name": "...", "light": {...}, "dark": {...}}'
          onChange={(e) => setReply(e.target.value)}
        />
      </label>

      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          buttonStyle="secondary"
          size="small"
          type="button"
          disabled={!reply.trim()}
          onClick={() => setParsedFor(reply)}
        >
          Preview
        </Button>
        <Button
          buttonStyle="primary"
          size="small"
          type="button"
          disabled={!result?.ok}
          onClick={use}
        >
          Use this theme
        </Button>
      </div>

      {result && !result.ok && (
        <ul style={{ color: 'var(--theme-error-500)', margin: 0, paddingLeft: 18 }}>
          {result.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {result?.ok && (
        <>
          {result.fixes.length > 0 && (
            <div>
              <strong>Auto-fixed for readability</strong>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {result.fixes.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
          )}
          {result.warnings.length > 0 && (
            <div>
              <strong>Notes</strong>
              <ul style={{ margin: 0, paddingLeft: 18, opacity: 0.8 }}>
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          <ThemePreview theme={result.theme} festName={festName || 'Your fest'} />
        </>
      )}
    </div>
  )
}
