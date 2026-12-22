// Modules of the web app that only make sense in a browser, swapped for the server's stand-ins.
import { fileURLToPath } from 'node:url'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))

export const shims = Object.fromEntries(
  ['sync', 'calendar', 'celebration', 'supabase'].map((name) => [here(`../src/${name}.ts`), here(`./src/shims/${name}.ts`)]),
)
