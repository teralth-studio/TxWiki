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
  /* Node unit tests run with node --test; browser tests use Playwright. */
  testMatch: '**/*.spec.{js,ts}',
  /* Run tests in files in parallel */
  fullyParallel: true,
  snapshotPathTemplate:'{testDir}/{testFilePath}-snapshots/{arg}-{projectName}{ext}',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Cross-browser editor and visual tests need more setup time in CI containers. */
  timeout: process.env.CI ? 60_000 : 30_000,
  expect: {
    timeout: process.env.CI ? 10_000 : 5_000,
  },
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Use half of CI capacity; cap local runs to avoid browser-process overload. */
  workers: process.env.CI ? '50%' : 4,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: process.env.GITHUB_ACTIONS === 'true'
    ? [['github'], ['html', { open: 'never' }]]
    : 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    locale: 'en-US',
    timezoneId: 'UTC',
    /* Base URL to use in actions like `await page.goto('')`. */
    // baseURL: 'http://localhost:3000',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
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
      testMatch: [
        '**/mobile/**/*.spec.js',
        '**/public-localization.spec.js',
        '**/public-navigation.spec.js',
        '**/admin-updates-runtime.spec.js',
        '**/frontend-cutover.spec.js',
        '**/maintenance-runtime.spec.js',
        '**/update24-editor.spec.ts',
        '**/editor-catalog.spec.ts',
        '**/editor-nesting.spec.ts',
      ],
      use: { ...devices['Pixel 7'], browserName: 'chromium' },
    },
    {
      name: 'mobile-webkit',
      testMatch: [
        '**/mobile/**/*.spec.js',
        '**/public-localization.spec.js',
        '**/public-navigation.spec.js',
        '**/admin-updates-runtime.spec.js',
        '**/frontend-cutover.spec.js',
        '**/maintenance-runtime.spec.js',
        '**/update24-editor.spec.ts',
        '**/editor-catalog.spec.ts',
        '**/editor-nesting.spec.ts',
      ],
      use: { ...devices['iPhone 13'], browserName: 'webkit' },
    },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  // webServer: {
  //   command: 'npm run start',
  //   url: 'http://localhost:3000',
  //   reuseExistingServer: !process.env.CI,
  // },
});
