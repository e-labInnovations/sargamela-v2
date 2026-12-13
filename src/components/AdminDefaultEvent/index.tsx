'use client'

import { useEffect } from 'react'
import { useConfig } from '@payloadcms/ui'
import { useTenantSelection } from '@payloadcms/plugin-multi-tenant/client'

/**
 * The event picker must never be empty: with no event selected the plugin lists every
 * event's records mixed together, and nothing in a row says which event it belongs to.
 * When nothing is selected (first login, or the picker was cleared), select the active
 * event, or the first event when none is active. Renders nothing.
 */
export const AdminDefaultEvent = () => {
  const { selectedTenantID, options, setTenant } = useTenantSelection()
  const {
    config: {
      serverURL,
      routes: { api },
    },
  } = useConfig()

  useEffect(() => {
    if (selectedTenantID !== undefined || options.length === 0) return
    let cancelled = false

    const pickDefault = async () => {
      let activeId: string | undefined
      try {
        const res = await fetch(
          `${serverURL}${api}/events?where[isActive][equals]=true&limit=1&depth=0&select[id]=true`,
          { credentials: 'include' },
        )
        if (res.ok) activeId = (await res.json())?.docs?.[0]?.id
      } catch {
        // fall back to the first event below
      }
      if (cancelled) return
      const isOption = options.some((o) => String(o.value) === String(activeId))
      const id = isOption ? activeId : options[0]?.value
      if (id !== undefined) setTenant({ id, refresh: true })
    }

    void pickDefault()
    return () => {
      cancelled = true
    }
  }, [selectedTenantID, options, setTenant, serverURL, api])

  return null
}

export default AdminDefaultEvent
