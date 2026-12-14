import { Banner } from '@payloadcms/ui/elements/Banner'
import React from 'react'

import { NoEventsNotice } from './NoEventsNotice'
import './index.scss'

const baseClass = 'before-dashboard'

const BeforeDashboard: React.FC = () => {
  return (
    <div className={baseClass}>
      <NoEventsNotice />
      <Banner className={`${baseClass}__banner`} type="success">
        <h4>Welcome to your dashboard!</h4>
      </Banner>
      Pick an event in the menu to manage it.
    </div>
  )
}

export default BeforeDashboard
