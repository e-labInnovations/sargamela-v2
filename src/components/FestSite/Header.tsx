import { Menu, X, RefreshCw } from 'lucide-react'
import { EventSetting } from '@/payload-types'
import { cn } from '@/utilities/ui'
import { Media } from '../Media'
import ColorModeToggle from './ColorModeToggle'

interface HeaderProps {
  settings: EventSetting
  setMobileMenuOpen: (open: boolean) => void
  mobileMenuOpen: boolean
  secondsRemaining?: number
  isLoading?: boolean
}

const Header = ({
  settings,
  setMobileMenuOpen,
  mobileMenuOpen,
  secondsRemaining = 0,
  isLoading = false,
}: HeaderProps) => {
  const programStatus = settings.festStatus
  const isUpdating = secondsRemaining <= 5

  return (
    <div className="px-4 py-3 flex items-center justify-between">
      <div className="flex items-center gap-3">
        {settings.festLogo && (
          <Media resource={settings.festLogo} size="40px" className="w-10 h-10 object-contain" />
        )}
        <div>
          <h1 className="text-lg font-malayalam font-bold text-header-foreground leading-tight">
            {settings.festName}
          </h1>
          <div className="flex items-center gap-1 text-xs">
            <div
              className={cn(
                'w-2 h-2 rounded-full',
                programStatus === 'live'
                  ? 'bg-success ring-1 ring-header-foreground/40 animate-pulse'
                  : programStatus === 'upcoming'
                    ? 'bg-warning ring-1 ring-header-foreground/40 animate-pulse'
                    : 'bg-header-foreground/50',
              )}
            ></div>
            <span
              className={
                programStatus === 'live'
                  ? 'font-bold px-1.5 rounded bg-success text-success-foreground'
                  : programStatus === 'upcoming'
                    ? 'font-bold px-1.5 rounded bg-warning text-foreground'
                    : 'text-header-foreground/70'
              }
            >
              {programStatus.charAt(0).toUpperCase() + programStatus.slice(1)}
            </span>
          </div>
        </div>
      </div>

      {/* Right side controls */}
      <div className="flex items-center gap-2">
        {/* Countdown indicator - compact mobile friendly */}
        {!isLoading && (
          <div
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-md transition-colors',
              isUpdating
                ? 'bg-success text-success-foreground'
                : 'bg-muted text-muted-foreground hover:bg-muted/70',
            )}
          >
            <RefreshCw className={cn('w-3 h-3', isUpdating && 'animate-spin')} strokeWidth={2.5} />
            <span className="text-[10px] font-semibold tabular-nums">
              {isUpdating ? '...' : `${secondsRemaining}s`}
            </span>
          </div>
        )}

        <ColorModeToggle className="text-header-foreground hover:bg-header-foreground/10" />

        {/* Menu button */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 hover:bg-header-foreground/10 rounded-lg transition-colors"
        >
          {mobileMenuOpen ? (
            <X className="w-6 h-6 text-header-foreground" />
          ) : (
            <Menu className="w-6 h-6 text-header-foreground" />
          )}
        </button>
      </div>
    </div>
  )
}

export default Header
