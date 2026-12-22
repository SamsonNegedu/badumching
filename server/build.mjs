import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { shims } from './aliases.mjs'

const webShims = {
  name: 'web-shims',
  setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, (args) => {
      const target = resolve(dirname(args.importer), args.path) + '.ts'
      return shims[target] && existsSync(target) ? { path: shims[target] } : undefined
    })
  },
}

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  packages: 'external',
  tsconfig: 'tsconfig.json',
  plugins: [webShims],
  logLevel: 'warning',
})
