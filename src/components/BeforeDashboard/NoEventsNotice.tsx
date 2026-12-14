'use client'

import { Banner, useAuth } from '@payloadcms/ui'
import React from 'react'

import { userEventIds } from '@/access/roles'
import type { User } from '@/payload-types'

/** Tells an event admin with no assigned events why the admin looks empty. */
export const NoEventsNotice: React.FC = () => {
  const { user } = useAuth<User>()

  if (user?.role !== 'event-admin' || userEventIds(user).length > 0) return null

  return <Banner type="error">No events assigned — ask a super admin.</Banner>
}

export default NoEventsNotice
