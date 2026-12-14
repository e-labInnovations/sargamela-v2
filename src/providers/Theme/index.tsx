'use client'

import React, { createContext, use, useCallback, useEffect, useState } from 'react'

import type { Theme, ThemeContextType } from './types'

import { COLOR_MODE_STORAGE_KEY } from '@/themes/colorMode'
import { themeIsValid } from './types'

const initialContext: ThemeContextType = {
  setTheme: () => null,
  theme: undefined,
  allowToggle: false,
}

const ThemeContext = createContext(initialContext)

/**
 * Mirrors the mode that the InitTheme script already applied to <html>. The script owns the
 * first-paint decision; this provider only reads it and persists visitor changes.
 */
export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const [theme, setThemeState] = useState<Theme | undefined>(undefined)
  const [allowToggle, setAllowToggle] = useState(false)

  useEffect(() => {
    const root = document.documentElement
    const current = root.getAttribute('data-theme')
    setThemeState(themeIsValid(current) ? current : 'light')
    setAllowToggle(root.getAttribute('data-color-toggle') === 'on')
  }, [])

  const setTheme = useCallback((themeToSet: Theme | null) => {
    if (themeToSet === null) return
    setThemeState(themeToSet)
    try {
      window.localStorage.setItem(COLOR_MODE_STORAGE_KEY, themeToSet)
    } catch {
      // storage unavailable (private mode): the change still applies for this page view
    }
    document.documentElement.setAttribute('data-theme', themeToSet)
  }, [])

  return <ThemeContext value={{ setTheme, theme, allowToggle }}>{children}</ThemeContext>
}

export const useTheme = (): ThemeContextType => use(ThemeContext)
