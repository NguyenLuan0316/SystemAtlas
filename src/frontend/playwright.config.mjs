import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '../../tests/e2e', testMatch: '**/workspace.spec.mjs', workers: 1,
  timeout: 65_000, use: { baseURL: 'http://127.0.0.1:5173', browserName: 'chromium',
    launchOptions: { executablePath: process.env.ATLAS_BROWSER || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] } },
});
