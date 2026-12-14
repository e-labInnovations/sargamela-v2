import Script from 'next/script'
import React from 'react'

import { buildInitScript, type ColorMode } from '@/themes/colorMode'

export const InitTheme: React.FC<{ defaultMode: ColorMode; allowToggle: boolean }> = ({
  defaultMode,
  allowToggle,
}) => {
  return (
    // eslint-disable-next-line @next/next/no-before-interactive-script-outside-document
    <Script
      dangerouslySetInnerHTML={{ __html: buildInitScript({ defaultMode, allowToggle }) }}
      id="theme-script"
      strategy="beforeInteractive"
    />
  )
}
