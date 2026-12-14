'use client'

import { Button, toast, useAuth, useDocumentInfo } from '@payloadcms/ui'
import React, { useState } from 'react'

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const ERROR_MESSAGES: Record<string, string> = {
  'slug-taken': 'An event with that slug already exists.',
  'invalid-slug': 'The slug may only contain lowercase letters, numbers and hyphens.',
  'name-required': 'A name is required.',
  'clone-failed': 'Cloning failed. Nothing was created.',
}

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
    try {
      const res = await fetch(`/api/events/${id}/clone`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, slug }),
      })
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string }
      if (!res.ok || !body.id) {
        toast.error(ERROR_MESSAGES[body.error ?? ''] ?? 'Cloning failed.')
        return
      }
      toast.success(`Created "${name}"`)
      // Full reload so the tenant picker lists the new event.
      window.location.assign(`/admin/collections/events/${body.id}`)
    } catch {
      toast.error('Cloning failed.')
    } finally {
      setBusy(false)
    }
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
