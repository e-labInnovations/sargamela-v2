import { execFileSync } from 'node:child_process'

import { expect, test } from '@playwright/test'

type SeedState = {
  alphaId: string
  betaId: string
  mediaId: string
  originallyActiveIds: string[]
}

/** Runs the Local API helper in its own process (Playwright cannot load the Payload config). */
const runHelper = (...args: string[]): string =>
  execFileSync('npx', ['payload', 'run', 'tests/e2e/helpers/events.ts', ...args], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--no-deprecation' },
  })

let state: SeedState | undefined

test.describe('Frontend', () => {
  test.beforeAll(() => {
    const output = runHelper('seed')
    const line = output.split('\n').find((l) => l.startsWith('E2E_STATE '))
    if (!line) throw new Error(`seed helper printed no state:\n${output}`)
    state = JSON.parse(line.slice('E2E_STATE '.length)) as SeedState
  })

  test.afterAll(() => {
    if (state) runHelper('cleanup', JSON.stringify(state))
  })

  test('home shows active event name', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Alpha Fest').first()).toBeVisible()
    await expect(page.getByText('Beta Fest')).toHaveCount(0)
    // Server-rendered metadata comes from the event's SEO document.
    await expect(page).toHaveTitle(/Alpha Fest/)

    runHelper('activate', state!.betaId)

    await page.reload()
    await expect(page.getByText('Beta Fest').first()).toBeVisible()
    await expect(page.getByText('Alpha Fest')).toHaveCount(0)
    await expect(page).toHaveTitle(/Beta Fest/)
  })
})
