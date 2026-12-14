import path from 'path'
import { fileURLToPath } from 'url'

const dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Where Payload stores uploaded media. Deploys set MEDIA_DIR (an absolute path outside the
 * release) so uploads survive releases; locally it stays <repo>/public/media.
 */
export const mediaStaticDir = (): string =>
  process.env.MEDIA_DIR || path.resolve(dirname, '../../public/media')
