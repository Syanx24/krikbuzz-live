import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 60000,
  use: { channel: process.env.BROWSER_CHANNEL || 'chrome', trace: 'retain-on-failure' },
})
