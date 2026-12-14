// @vitest-environment node
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'

import { mediaStaticDir } from '@/utilities/mediaDir'
import { GET } from '@/app/(frontend)/api/health/route'

const original = process.env.MEDIA_DIR

afterEach(() => {
  if (original === undefined) delete process.env.MEDIA_DIR
  else process.env.MEDIA_DIR = original
})

describe('deploy readiness', () => {
  it('mediaStaticDir defaults to the repo public/media', () => {
    delete process.env.MEDIA_DIR
    expect(mediaStaticDir()).toBe(path.resolve(process.cwd(), 'public/media'))
  })

  it('mediaStaticDir honours MEDIA_DIR', () => {
    process.env.MEDIA_DIR = '/tmp/x'
    expect(mediaStaticDir()).toBe('/tmp/x')
  })

  it('health route returns ok', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
