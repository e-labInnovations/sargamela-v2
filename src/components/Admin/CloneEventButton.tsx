'use client'

import { Button, toast, useAuth, useDocumentInfo } from '@payloadcms/ui'
import React, { useState } from 'react'

import { cloneEvent, slugify } from './eventAdmin/clone'

/** Admin button on the event edit view: copies the event (without results) into a new one. */
export const CloneEventButton: React.FC = () => {
  const { id, data } = useDocumentInfo()
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)

  if (!id || user?.role !== 'super-admin') return null

  const onClick = async () => {
    const name = window.prompt('Name of the new event', '')?.trim()
    if (!name) return
    const slug = window.prompt('Slug of the new event', slugify(name))?.trim()
    if (!slug) return

    setBusy(true)
    const result = await cloneEvent(String(id), name, slug)
    if (!result.ok) {
      toast.error(result.message)
      setBusy(false)
      return
    }
    toast.success(`Created "${name}"`)
    // Full reload so the tenant picker lists the new event.
    window.location.assign(`/admin/collections/events/${result.id}`)
  }

  return (
    <div className="field-type">
      <Button buttonStyle="secondary" disabled={busy} onClick={onClick} size="medium">
        {busy ? 'Cloning…' : `Clone ${typeof data?.name === 'string' ? `"${data.name}"` : 'event'}`}
      </Button>
      <p style={{ marginTop: 8, color: 'var(--theme-elevation-500)' }}>
        Copies settings, SEO, categories, participants, items and pages. Results and grades are
        left empty; the copy is inactive and unlocked.
      </p>
    </div>
  )
}
