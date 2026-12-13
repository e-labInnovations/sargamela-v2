import type { Metadata } from 'next'

import type { Media, Page, Config } from '../payload-types'

import { mergeOpenGraph } from './mergeOpenGraph'

const getImageURL = (
  image: Media | Config['db']['defaultIDType'] | null | undefined,
  serverUrl: string,
) => {
  let url = serverUrl + '/og-image.webp'

  if (image && typeof image === 'object' && 'url' in image) {
    const ogUrl = image.sizes?.og?.url

    url = ogUrl ? serverUrl + ogUrl : serverUrl + image.url
  }

  return url
}

export const generateMeta = async (args: {
  doc: Partial<Page> | null
  baseUrl: string
}): Promise<Metadata> => {
  const { doc, baseUrl } = args

  const ogImage = getImageURL(doc?.meta?.image, baseUrl)

  const title = doc?.meta?.title ? doc?.meta?.title + ' | Madrasa Sargamela' : 'Madrasa Sargamela'

  return {
    description: doc?.meta?.description,
    openGraph: mergeOpenGraph({
      description: doc?.meta?.description || '',
      images: ogImage
        ? [
            {
              url: ogImage,
            },
          ]
        : undefined,
      title,
      url: Array.isArray(doc?.slug) ? doc?.slug.join('/') : '/',
    }),
    title,
  }
}
