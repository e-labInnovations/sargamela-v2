import type { GlobalConfig } from 'payload'
import { authenticated } from '@/access/authenticated'
import { anyone } from '@/access/anyone'
import { seoFields } from './seoFields'

export const SEO: GlobalConfig = {
  slug: 'seo',
  label: 'SEO (legacy)',
  access: {
    read: anyone,
    update: authenticated,
  },
  fields: seoFields,
}

export default SEO
