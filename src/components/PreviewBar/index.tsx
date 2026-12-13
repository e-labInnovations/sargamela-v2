import React from 'react'

/** Fixed bar shown while an admin views an event through the preview cookie. */
export const PreviewBar: React.FC<{ eventName: string; exitHref?: string }> = ({
  eventName,
  exitHref = '/next/preview-event?clear=1',
}) => (
  <div
    role="status"
    className="fixed bottom-3 left-1/2 z-[9999] flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/85 px-4 py-2 text-sm text-white shadow-lg"
  >
    <span>Previewing {eventName}</span>
    <span aria-hidden="true">&mdash;</span>
    {/* Plain anchor: the route sets a cookie and redirects, it must not be prefetched. */}
    <a href={exitHref} className="font-semibold underline">
      Exit preview
    </a>
  </div>
)
