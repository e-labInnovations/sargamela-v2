import type { Config } from '@/payload-types'

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { unstable_cache } from 'next/cache'

type Collection = keyof Config['collections']

async function getDocument(collection: Collection, slug: string, tenant?: string, depth = 0) {
  const payload = await getPayload({ config: configPromise })

  const page = await payload.find({
    collection,
    depth,
    where: {
      and: [{ slug: { equals: slug } }, ...(tenant ? [{ tenant: { equals: tenant } }] : [])],
    },
  })

  return page.docs[0]
}

/**
 * Returns a unstable_cache function mapped with the cache tag for the slug
 */
export const getCachedDocument = (collection: Collection, slug: string, tenant?: string) =>
  unstable_cache(
    async () => getDocument(collection, slug, tenant),
    [collection, slug, tenant ?? 'all'],
    {
      tags: [`${collection}_${slug}`],
    },
  )
