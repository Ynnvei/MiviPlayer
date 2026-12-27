import { defineConfig } from '@playwright/test'
import base from './playwright.config'
export default defineConfig({ ...base, testMatch:['**/karaoke.spec.ts','**/client-fixes.spec.ts'], use:{...base.use,baseURL:'http://127.0.0.1:5174'},webServer:{command:'npx vite --host 127.0.0.1 --port 5174 --strictPort',url:'http://127.0.0.1:5174',reuseExistingServer:false} })
