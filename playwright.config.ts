import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:4180';

export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  projects: [
    {
      name: 'desktop',
      testMatch: [
        '**/spike/desktop.spec.ts',
        '**/foundation/desktop.spec.ts',
        '**/core/desktop.spec.ts',
        '**/core/codex.spec.ts',
      ],
    },
    { name: 'storage', testMatch: '**/foundation/storage.spec.ts' },
    {
      name: 'web',
      testMatch: '**/foundation/web.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: url },
    },
  ],
  webServer: {
    command:
      'vite preview --config apps/web/vite.config.ts --port 4180 --strictPort',
    url,
    reuseExistingServer: false,
  },
});
