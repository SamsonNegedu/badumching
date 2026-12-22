import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import { shims } from './aliases.mjs'

export default defineConfig({
  plugins: [
    {
      name: 'web-shims',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !source.startsWith('.')) return
        const target = resolve(dirname(importer), source) + '.ts'
        if (shims[target] && existsSync(target)) return shims[target]
      },
    },
  ],
  test: { include: ['test/**/*.test.ts'], env: { TZ: 'Europe/London' } },
})
