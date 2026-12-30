import { defineConfig } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      webServer: [
        {
          command: 'pnpm -C packages/app exec vite preview --port 4173 --strictPort',
          cwd: workspaceRoot,
          url: 'http://localhost:4173',
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          command: 'pnpm -C packages/api exec tsx src/index.ts',
          cwd: workspaceRoot,
          url: 'http://localhost:8787/healthz',
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            ...process.env,
            DATABASE_URL: 'postgres://postgres:postgres@localhost:54329/postgres',
            NODE_ENV: 'test',
            AUTH_BYPASS_SUBJECTS: process.env.AUTH_BYPASS_SUBJECTS ?? 'alice,bob',
            SESSION_SECRET: 'test-secret',
            HOUSEHOLD_SUBJECTS: 'alice,bob',
            HOUSEHOLD_ID: 'theo',
            OIDC_ISSUER: 'http://localhost:9999',
            OIDC_CLIENT_ID: 'theo-e2e',
            OIDC_CLIENT_SECRET: 'test-oidc-secret',
            BASE_URL: 'http://localhost:4173',
            SSE_TICK_MS: '200',
            PORT: '8787',
          },
        },
      ],
    },
  ],
})
