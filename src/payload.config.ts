import { postgresAdapter } from '@payloadcms/db-postgres'
import sharp from 'sharp'
import path from 'path'
import { buildConfig, PayloadRequest } from 'payload'
import { fileURLToPath } from 'url'

import { Users } from './collections/Users'
import { plugins } from './plugins'
import { defaultLexical } from '@/fields/defaultLexical'
import { getServerSideURL } from './utilities/getURL'
import { collections } from './collections'
import endpoints from './endpoints'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const isBuildPhase =
  process.env.NEXT_PHASE === 'phase-production-build' ||
  process.env.PAYLOAD_DISABLE_PROD_MIGRATIONS === 'true'

export default buildConfig({
  admin: {
    components: {
      graphics: {
        Logo: '@/components/AdminGraphics/Logo#AdminLogo',
        Icon: '@/components/AdminGraphics/Icon#AdminIcon',
      },
      beforeLogin: ['@/components/BeforeLogin'],
      beforeDashboard: ['@/components/BeforeDashboard'],
      // Keeps the event picker from ever being empty (see the component).
      beforeNavLinks: ['@/components/AdminDefaultEvent#AdminDefaultEvent'],
    },
    meta: {
      titleSuffix: ' | Madrasa Sargamela',
      icons: [
        { rel: 'icon', type: 'image/x-icon', url: '/favicon.ico' },
        { rel: 'icon', type: 'image/png', url: '/icon.png' },
        { rel: 'apple-touch-icon', url: '/apple-touch-icon.png' },
      ],
      openGraph: {
        images: [{ url: '/og-image.webp', width: 1200, height: 630 }],
      },
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
    user: Users.slug,
    livePreview: {
      breakpoints: [
        {
          label: 'Mobile',
          name: 'mobile',
          width: 375,
          height: 667,
        },
        {
          label: 'Tablet',
          name: 'tablet',
          width: 768,
          height: 1024,
        },
        {
          label: 'Desktop',
          name: 'desktop',
          width: 1440,
          height: 900,
        },
      ],
    },
  },
  // This config helps us configure global or default features that the other editors can inherit
  editor: defaultLexical,
  db: postgresAdapter({
    idType: 'uuid',
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    // Run migrations only when the server starts, never during `next build` (CI builds have no
    // database; the old site is still serving on a VPS build). PAYLOAD_DISABLE_PROD_MIGRATIONS
    // lets any other no-database context opt out too.
    prodMigrations: isBuildPhase ? undefined : migrations,
  }),
  collections: collections,
  cors: [getServerSideURL()].filter(Boolean),
  plugins,
  secret: process.env.PAYLOAD_SECRET,
  sharp,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  jobs: {
    access: {
      run: ({ req }: { req: PayloadRequest }): boolean => {
        // Allow logged in users to execute this endpoint (default)
        if (req.user) return true

        // If there is no logged in user, then check
        // for the Vercel Cron secret to be present as an
        // Authorization header:
        const authHeader = req.headers.get('authorization')
        return authHeader === `Bearer ${process.env.CRON_SECRET}`
      },
    },
    tasks: [],
  },
  endpoints: endpoints,
})
