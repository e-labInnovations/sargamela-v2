import { defineConfig, devices } from '@playwright/test'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import 'dotenv/config'

import { assertTestDatabase } from './tests/e2e/helpers/testDatabase'

// Fail fast: the dev server (and the seed helper) would use this DATABASE_URL.
assertTestDatabase(process.env.DATABASE_URL)

/**
 * See https://playwright.dev/docs/test-configuration.
 */
const port = process.env.E2E_PORT ?? '3100'

export default defineConfig({
  testDir: './tests/e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL: `http://localhost:${port}`,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
  ],
  webServer: {
    command: `pnpm dev --port ${port}`,
    reuseExistingServer: false,
    // `/` answers 404 while no event is active, which Playwright would treat as not ready.
    url: `http://localhost:${port}/admin/login`,
  },
})
