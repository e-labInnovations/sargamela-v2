import React from 'react'

import { EventControls } from './EventControls'
import { NoEventsNotice, PickEventHint } from './NoEventsNotice'
import './index.scss'

const baseClass = 'before-dashboard'

const BeforeDashboard: React.FC = () => {
  return (
    <div className={baseClass}>
      <NoEventsNotice />
      <EventControls />
      <p className={`${baseClass}__hint`}>
        <PickEventHint />
      </p>
    </div>
  )
}

export default BeforeDashboard
