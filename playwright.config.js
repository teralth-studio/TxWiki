// @ts-check
import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/**
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests',
  /* Root unit tests use the npm test script; browser tests use Playwright. */
  testMatch: '**/*.spec.{js,ts}',
  /* Run tests in files in parallel */
  fullyParallel: true,
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-{projectName}{ext}',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Cross-browser editor and visual tests need more setup time in CI and local Windows runs. */
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Keep local runs responsive and CI within the runner's available cores. */
  workers: process.env.CI ? 2 : 4,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    // baseURL: 'http://localhost:3000',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
    navigationTimeout: 45_000,
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      testIgnore: '**/mobile/**',
      use: { ...devices['Desktop Chrome'] },
    },

    {
      name: 'firefox',
      testIgnore: '**/mobile/**',
      use: { ...devices['Desktop Firefox'] },
    },

    {
      name: 'webkit',
      testIgnore: '**/mobile/**',
      use: { ...devices['Desktop Safari'] },
    },

    {
      name: 'mobile-chromium',
      testMatch: '**/mobile/**/*.spec.js',
      use: { ...devices['Pixel 7'], browserName: 'chromium' },
    },
    {
      name: 'mobile-webkit',
      testMatch: '**/mobile/**/*.spec.js',
      use: { ...devices['iPhone 13'], browserName: 'webkit' },
    },
  ],
});