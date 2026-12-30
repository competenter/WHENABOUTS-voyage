import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://127.0.0.1:4317' },
  // Uses the installed Google Chrome, so no separate browser download is needed.
  // WEBKIT=1 adds Playwright's WebKit. WEBKIT=/path/to/pw_run.sh uses another installed build.
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1200, height: 1000 } } },
    {
      name: 'phone',
      testMatch: /(tutorial|what-if|explanations|editing|resets|drift)\.spec/,
      use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 390, height: 844 }, hasTouch: true },
    },
    ...(process.env.WEBKIT ? [
          {
            name: 'webkit',
            use: {
              ...devices['Desktop Safari'],
              viewport: { width: 1200, height: 1000 },
              launchOptions: process.env.WEBKIT === '1' ? {} : { executablePath: process.env.WEBKIT },
            },
          },
        ] : []),
  ],
  webServer: {
    command: 'npm run build && npx vite preview --host 127.0.0.1 --port 4317 --strictPort',
    url: 'http://127.0.0.1:4317',
    reuseExistingServer: false,
  },
});
