import react from '@vitejs/plugin-react'
import { configDefaults } from 'vitest/config'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Stamped into the bundle so a device can say which build it runs (Settings shows it).
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  plugins: [react()],
  server: {
    // Tunnels for trying the app and its MCP server from outside this machine.
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.io', '.trycloudflare.com'],
    // As in production (deploy/Caddyfile): the MCP server shares the app's address.
    proxy: Object.fromEntries(['/mcp', '/.well-known/oauth-protected-resource'].map((path) => [path, 'http://localhost:3000'])),
  },
  // Worktree copies under .claude/ are other branches; their tests are not this checkout's.
  test: { exclude: [...configDefaults.exclude, '.claude/**'] },
  build: {
    // Old enough that a two-year-old iPhone still parses the bundle: newer syntax is lowered
    // by esbuild, and regex features WebKit gained later are deferred to runtime.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari15'],
  },
})
