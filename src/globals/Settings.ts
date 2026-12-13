import type { GlobalConfig } from 'payload'
import { authenticated } from '@/access/authenticated'
import { authenticatedOrPublished } from '@/access/authenticatedOrPublished'
import hooks from './hooks'
import { settingsFields } from './settingsFields'

export const Settings: GlobalConfig = {
  slug: 'settings',
  label: 'Settings (legacy)',
  access: {
    read: authenticatedOrPublished,
    update: authenticated,
  },
  fields: settingsFields,
  hooks: hooks,
}

export default Settings
