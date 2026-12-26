import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

let remote = false
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'exclude-offline-stats',
      apply: 'build',
      configResolved(config) {
        remote = Boolean(config.env.VITE_SUPABASE_URL && config.env.VITE_SUPABASE_ANON_KEY)
      },
      writeBundle(options) {
        if (remote && options.dir)
          rmSync(resolve(options.dir, 'lifetime-stats.json'), { force: true })
      },
    },
  ],
  // Ensure env variables prefixed with VITE_ are exposed to the browser
  envPrefix: 'VITE_',
})
