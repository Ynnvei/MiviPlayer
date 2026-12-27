import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests', testMatch: ['**/companion.spec.ts', '**/client.spec.ts', '**/client-fixes.spec.ts', '**/artwork-mesh.spec.ts', '**/artwork-amll.spec.ts', '**/karaoke.spec.ts', '**/performance.spec.ts'], timeout: 30000,
  fullyParallel: false, workers: 1,
  use: { channel: 'chromium', baseURL: 'http://127.0.0.1:5173', viewport: { width: 1440, height: 940 },
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] }, trace: 'retain-on-failure' },
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5173', reuseExistingServer: false },
})
