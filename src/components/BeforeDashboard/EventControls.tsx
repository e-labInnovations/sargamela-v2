'use client'

import { Button, toast, useAuth } from '@payloadcms/ui'
import Link from 'next/link'
import React, { useCallback, useEffect, useState } from 'react'

import { cloneEvent, openWithEventSelected, slugify } from '@/components/Admin/eventAdmin/clone'
import type { User } from '@/payload-types'

type EventRow = {
  id: string
  name: string
  slug: string
  description?: string | null
  isActive?: boolean | null
  locked?: boolean | null
}

const baseClass = 'event-controls'

/**
 * Super-admin dashboard cards: which event the main site shows (and switching it), and
 * creating a new event by copying an existing one. Event admins see nothing here.
 */
export const EventControls: React.FC = () => {
  const { user } = useAuth<User>()
  const isSuper = user?.role === 'super-admin'
  const [events, setEvents] = useState<EventRow[] | null>(null)
  const [loadError, setLoadError] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        '/api/events?limit=200&depth=0&sort=-createdAt&select[name]=true&select[slug]=true&select[description]=true&select[isActive]=true&select[locked]=true',
        { credentials: 'include' },
      )
      if (!res.ok) throw new Error(String(res.status))
      setEvents(((await res.json()).docs ?? []) as EventRow[])
      setLoadError(false)
    } catch {
      setLoadError(true)
    }
  }, [])

  useEffect(() => {
    if (isSuper) void load()
  }, [isSuper, load])

  if (!isSuper) return null
  if (loadError) return <p className={`${baseClass}__error`}>Could not load events.</p>
  if (!events) return <p className={`${baseClass}__muted`}>Loading events…</p>

  return (
    <div className={baseClass}>
      <ActiveEventCard events={events} onChanged={load} />
      <NewEventCard events={events} />
    </div>
  )
}

const ActiveEventCard: React.FC<{ events: EventRow[]; onChanged: () => Promise<void> }> = ({
  events,
  onChanged,
}) => {
  const active = events.find((e) => e.isActive) ?? null
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState<string>('')
  const [busy, setBusy] = useState(false)

  const others = events.filter((e) => e.id !== active?.id)
  const chosen = events.find((e) => e.id === choice) ?? null

  const startEditing = () => {
    setChoice(others[0]?.id ?? '')
    setEditing(true)
  }

  const makeLive = async () => {
    if (!chosen) return
    const ok = window.confirm(
      `Make "${chosen.name}" live?\n\nThe main site and the live screen switch to it now` +
        (active ? `, and "${active.name}" stops being live.` : '.'),
    )
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/events/${chosen.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: true }),
      })
      if (!res.ok) throw new Error(String(res.status))
      toast.success(`"${chosen.name}" is now live`)
      setEditing(false)
      await onChanged()
    } catch {
      toast.error('Could not switch the live event.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`${baseClass}__card`}>
      <h3 className={`${baseClass}__title`}>Live on the main site</h3>
      {active ? (
        <div className={`${baseClass}__live`}>
          <span className={`${baseClass}__dot`} aria-hidden />
          <strong>{active.name}</strong>
          {active.locked ? <span className={`${baseClass}__badge`}>Locked</span> : null}
        </div>
      ) : null}
      {active?.description ? (
        <p className={`${baseClass}__description`}>{active.description}</p>
      ) : null}
      {active ? null : (
        <p className={`${baseClass}__warn`}>
          No event is live. Visitors see “No event is live right now”.
        </p>
      )}
      {active ? (
        <div className={`${baseClass}__links`}>
          <a href="/" target="_blank" rel="noreferrer">
            View site ↗
          </a>
          <a href="/live" target="_blank" rel="noreferrer">
            Live screen ↗
          </a>
          <Link href={`/admin/collections/events/${active.id}`}>Edit event</Link>
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault()
              openWithEventSelected(active.id, '/admin/collections/eventSettings')
            }}
          >
            Event settings
          </a>
        </div>
      ) : null}

      {!editing ? (
        others.length > 0 ? (
          <Button buttonStyle="secondary" size="small" onClick={startEditing}>
            {active ? 'Change live event' : 'Choose live event'}
          </Button>
        ) : null
      ) : (
        <div className={`${baseClass}__form`}>
          <label className={`${baseClass}__label`}>
            Event to make live
            <select value={choice} onChange={(e) => setChoice(e.target.value)} disabled={busy}>
              {others.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                  {e.locked ? ' (locked)' : ''}
                </option>
              ))}
            </select>
          </label>
          {chosen?.description ? (
            <p className={`${baseClass}__description`}>{chosen.description}</p>
          ) : null}
          {chosen ? (
            <a
              className={`${baseClass}__preview`}
              href={`/next/preview-event?event=${encodeURIComponent(chosen.slug)}`}
              target="_blank"
              rel="noreferrer"
            >
              Preview “{chosen.name}” first ↗
            </a>
          ) : null}
          <div className={`${baseClass}__actions`}>
            <Button size="small" onClick={makeLive} disabled={busy || !chosen}>
              {busy ? 'Switching…' : 'Make live'}
            </Button>
            <Button buttonStyle="secondary" size="small" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

const NewEventCard: React.FC<{ events: EventRow[] }> = ({ events }) => {
  const defaultSource = (events.find((e) => e.isActive) ?? events[0])?.id ?? ''
  const [source, setSource] = useState(defaultSource)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)

  if (events.length === 0) {
    return (
      <section className={`${baseClass}__card`}>
        <h3 className={`${baseClass}__title`}>New event</h3>
        <p className={`${baseClass}__muted`}>
          No event to copy yet. <Link href="/admin/collections/events/create">Create one from scratch</Link>.
        </p>
      </section>
    )
  }

  const onName = (value: string) => {
    setName(value)
    if (!slugTouched) setSlug(slugify(value))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!source || !trimmed || !slug.trim()) return
    setBusy(true)
    const result = await cloneEvent(source, trimmed, slug.trim(), description.trim() || undefined)
    if (!result.ok) {
      toast.error(result.message)
      setBusy(false)
      return
    }
    toast.success(`Created "${trimmed}". Opening its settings…`)
    // Open the copy's settings so the intro text and SEO title get updated for the new year.
    openWithEventSelected(result.id, '/admin/collections/eventSettings')
  }

  return (
    <section className={`${baseClass}__card`}>
      <h3 className={`${baseClass}__title`}>New event</h3>
      <p className={`${baseClass}__muted`}>
        Copies settings, theme, SEO, categories, participants, items and pages. Results and grades
        start empty. The new event is not live until you make it live.
      </p>
      <form className={`${baseClass}__form`} onSubmit={submit}>
        <label className={`${baseClass}__label`}>
          Copy from
          <select value={source} onChange={(e) => setSource(e.target.value)} disabled={busy}>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
                {ev.isActive ? ' (live)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className={`${baseClass}__label`}>
          Name
          <input
            value={name}
            onChange={(e) => onName(e.target.value)}
            placeholder="Sargamela 2027-28"
            disabled={busy}
            required
          />
        </label>
        <label className={`${baseClass}__label`}>
          Slug
          <input
            value={slug}
            onChange={(e) => {
              setSlugTouched(true)
              setSlug(e.target.value)
            }}
            placeholder="sargamela-2027-28"
            pattern="[a-z0-9-]+"
            title="Lowercase letters, numbers and hyphens"
            disabled={busy}
            required
          />
        </label>
        <label className={`${baseClass}__label`}>
          Description <span className={`${baseClass}__optional`}>(optional)</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Venue, dates, or what's different this year"
            rows={2}
            disabled={busy}
          />
        </label>
        <div className={`${baseClass}__actions`}>
          <Button type="submit" size="small" disabled={busy || !name.trim() || !slug.trim()}>
            {busy ? 'Creating…' : 'Create event'}
          </Button>
        </div>
      </form>
    </section>
  )
}

export default EventControls
