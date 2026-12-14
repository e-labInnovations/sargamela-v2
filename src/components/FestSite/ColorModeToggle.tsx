'use client'

import { Moon, Sun } from 'lucide-react'

import { useTheme } from '@/providers/Theme'
import { cn } from '@/utilities/ui'

/** Sun/moon switch. Renders nothing unless the event allows visitors to change colour mode. */
const ColorModeToggle = ({ className }: { className?: string }) => {
  const { theme, setTheme, allowToggle } = useTheme()
  if (!allowToggle || !theme) return null

  const toDark = theme === 'light'
  return (
    <button
      type="button"
      onClick={() => setTheme(toDark ? 'dark' : 'light')}
      aria-label={toDark ? 'Switch to dark mode' : 'Switch to light mode'}
      className={cn('p-2 rounded-lg transition-colors hover:bg-muted text-foreground', className)}
    >
      {toDark ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
    </button>
  )
}

export default ColorModeToggle
