import path from 'path'
import { getPayload, type Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { User } from '@/payload-types'

import { uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
const userIds: string[] = []
const mediaIds: string[] = []
const formIds: string[] = []
const submissionIds: string[] = []

describe('shared collections are super-admin managed', () => {
  let eventAdmin: User
  let superAdmin: User
  let formId: string

  const asAdmin = () => ({ user: eventAdmin, overrideAccess: false as const })
  const asSuper = () => ({ user: superAdmin, overrideAccess: false as const })
  const anon = () => ({ overrideAccess: false as const })

  const newMedia = (user: User) =>
    payload.create({
      collection: 'media',
      data: { alt: 'shared' },
      filePath: path.resolve(process.cwd(), 'public/favicon.ico'),
      user,
      overrideAccess: false,
    })

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    superAdmin = await createTestUser(payload, { role: 'super-admin' })
    eventAdmin = await createTestUser(payload, { role: 'event-admin' })
    userIds.push(superAdmin.id, eventAdmin.id)
    const form = await payload.create({
      collection: 'forms',
      data: {
        title: uniqueSlug('form'),
        fields: [{ blockType: 'text', name: 'name', label: 'Name' }],
        confirmationType: 'redirect',
        redirect: { url: '/thanks' },
      } as never,
    })
    formId = form.id
    formIds.push(formId)
  })

  afterAll(async () => {
    for (const id of submissionIds) await payload.delete({ collection: 'form-submissions', id })
    for (const id of formIds) await payload.delete({ collection: 'forms', id })
    for (const id of mediaIds) await payload.delete({ collection: 'media', id })
    for (const id of userIds) await deleteTestUser(payload, id)
  })

  it('media: event admin creates and updates, but cannot delete; super admin can delete', async () => {
    const created = await newMedia(eventAdmin)
    mediaIds.push(created.id)
    await payload.update({ collection: 'media', id: created.id, data: { alt: 'changed' }, ...asAdmin() })
    await expect(
      payload.delete({ collection: 'media', id: created.id, ...asAdmin() }),
    ).rejects.toThrow()
    await payload.delete({ collection: 'media', id: created.id, ...asSuper() })
    mediaIds.splice(mediaIds.indexOf(created.id), 1)
  })

  it('media is publicly readable', async () => {
    await expect(payload.find({ collection: 'media', limit: 1, ...anon() })).resolves.toBeDefined()
  })

  it('forms: event admin cannot create, update or delete; super admin can', async () => {
    await expect(
      payload.create({
        collection: 'forms',
        data: { title: 'x', fields: [], confirmationType: 'redirect', redirect: { url: '/t' } } as never,
        ...asAdmin(),
      }),
    ).rejects.toThrow()
    await expect(
      payload.update({ collection: 'forms', id: formId, data: { title: 'y' }, ...asAdmin() }),
    ).rejects.toThrow()
    await expect(payload.delete({ collection: 'forms', id: formId, ...asAdmin() })).rejects.toThrow()
    await payload.update({ collection: 'forms', id: formId, data: { title: 'z' }, ...asSuper() })
  })

  it('forms stay publicly readable (page blocks populate them anonymously)', async () => {
    const form = await payload.findByID({ collection: 'forms', id: formId, ...anon() })
    expect(form.id).toBe(formId)
  })

  it('redirects: event admin is forbidden, super admin allowed', async () => {
    await expect(payload.find({ collection: 'redirects', ...asAdmin() })).rejects.toThrow()
    await expect(
      payload.create({
        collection: 'redirects',
        data: { from: '/x', to: { type: 'custom', url: '/y' } } as never,
        ...asAdmin(),
      }),
    ).rejects.toThrow()
    await expect(payload.find({ collection: 'redirects', ...asSuper() })).resolves.toBeDefined()
  })

  it('form submissions: anonymous may create; event admin cannot read', async () => {
    const submission = await payload.create({
      collection: 'form-submissions',
      data: { form: formId, submissionData: [{ field: 'name', value: 'Ann' }] },
      ...anon(),
    })
    submissionIds.push(submission.id)
    await expect(payload.find({ collection: 'form-submissions', ...asAdmin() })).rejects.toThrow()
    const { docs } = await payload.find({ collection: 'form-submissions', ...asSuper() })
    expect(docs.map((d) => d.id)).toContain(submission.id)
  })
})
