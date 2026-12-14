'use client'

import { Banner, useAuth } from '@payloadcms/ui'
import React from 'react'

import { userEventIds } from '@/access/roles'
import type { User } from '@/payload-types'

const hasNoEvents = (user: User | null | undefined): boolean =>
  user?.role === 'event-admin' && userEventIds(user).length === 0

/** Tells an event admin with no assigned events why the admin looks empty. */
export const NoEventsNotice: React.FC = () => {
  const { user } = useAuth<User>()

  if (!hasNoEvents(user)) return null

  return <Banner type="error">No events assigned — ask a super admin.</Banner>
}

/** The "pick an event" hint, left out when there is no event to pick. */
export const PickEventHint: React.FC = () => {
  const { user } = useAuth<User>()

  if (hasNoEvents(user)) return null

  return <>Pick an event in the menu to manage it.</>
}

export default NoEventsNotice
