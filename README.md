# Badumching

This is an app designed to help me with my weekly productivity, calendaring, gantt charts, etc.

## Self-hosting

The app is static files plus an optional Supabase project, served by Caddy from a small arm64 image that CI builds,
smoke-tests and publishes to `ghcr.io/samsonnegedu/badumching`.

**On Selfhostly (recommended).** CI deploys every green push to `main`:

1. Make the `badumching` package public on GitHub, or `docker login ghcr.io` on the server.
2. In Selfhostly, create an app from `compose.yaml` and route its `badumching` service (port 8080) through a tunnel.
3. Create a deploy hook for the app. In the GitHub repo, add variables `SELFHOSTLY_URL`, `SELFHOSTLY_APP_ID`,
   `SELFHOSTLY_NODE_ID` and the secret `SELFHOSTLY_DEPLOY_TOKEN`.
4. For sync, add variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; they are baked into the image.

Roll back by setting `IMAGE_TAG` to an earlier `sha-<commit>` or `X.Y.Z` tag in the app's environment.

**On any Docker host.**

```sh
docker build -t badumching \
  --build-arg VITE_SUPABASE_URL=https://<project>.supabase.co \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key> .
docker run -d -p 80:80 -p 443:443 -e SITE_ADDRESS=planner.example.com \
  -v caddy_data:/data badumching
```

- `SITE_ADDRESS` is your domain; Caddy fetches its HTTPS certificate on first start (ports 80 and 443 must reach the server). Behind a proxy or tunnel that handles HTTPS, leave it unset and map port 8080.
- HTTPS is required for installing the app and for notifications.
- The Supabase values are baked in at build time: rebuild after changing them. Leave both out to run without sync.
- In Supabase, add your site's URL under Authentication → URL Configuration (Site URL and Redirect URLs) so sign-in links return to it.
- `deploy/Caddyfile` sends every path to `index.html`, caches hashed assets for a year, and never caches the page.
- `scripts/docker-smoke.sh <image>` checks a built image the way CI does.

## Sync with Supabase (optional)

Out of the box everything lives in this browser's localStorage. To keep the planner the same across devices:

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor. It makes one `planners` table (one JSON document per user, row-level security on) and turns on Realtime for it. Then run `supabase/storage.sql`, which makes the `covers` bucket where uploaded cover images live (each user writes only inside their own folder; images are readable by link).
2. Enable the Email provider under Authentication → Providers (magic links are on by default).
   - Under Authentication → URL Configuration, set Site URL to your site (e.g. `https://plan.example.com`) and add it and `http://localhost:5174` to Redirect URLs. No `/**` needed: sign-in links return to the bare origin.
   - Optional: paste `supabase/magic-link.html` into Authentication → Emails → Templates → Magic Link so the email also carries a code to type (handy when the link opens in another browser).
   - Supabase's built-in mailer only sends to project team members, a few per hour. For other users, set custom SMTP under Authentication → Emails.
3. Copy `.env.example` to `.env.local` and paste the project URL and publishable key from Project Settings → API Keys (an older project's anon key works too, as `VITE_SUPABASE_ANON_KEY`). Keep the secret key out of any `VITE_` variable. Restart `npm run dev`.
4. In the app, open **Sync** at the bottom of the sidebar and enter your email. The link it sends signs you in.

Uploaded cover images show immediately on the device that picked them and are uploaded to the `covers` bucket on the next sync, so other devices get a link rather than the image data. Whatever was on the device that signs in first becomes the synced copy. After that the newest save wins, every edit uploads about a second after you stop typing, and other open devices pick it up live. API keys you paste into settings (Anthropic, Unsplash) never leave the device.

## Use it from Claude or Codex (MCP server)

`server/` is a small NestJS app that offers the planner's agent tools at `/mcp`. It needs cloud sync (above), and no
AI key: Claude or Codex brings the model.

1. In Supabase, run `supabase/planner_history.sql` in the SQL editor.
2. Under Authentication → OAuth Server: turn it on, set the authorization path to `/oauth/consent`, and allow dynamic
   client registration. Site URL must be where the web app is served.
3. Under Authentication → Sessions, leave time-box and inactivity timeout off, so apps stay signed in.
4. After the first CI publish, make the `badumching-mcp` package public on GitHub. Then update the Selfhostly app with
   the current `compose.yaml`, and set `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY`, `PUBLIC_URL` (the web app's own address; the existing tunnel route covers `/mcp`) and `TZ`
   (for example `Europe/London`). Both services deploy together from then on.
5. Connect, using `https://<your address>/mcp`:
   - claude.ai, desktop and phone: Settings → Connectors → Add custom connector (add it on the web; the phone picks it up).
   - Claude Code: `claude mcp add --transport http badumching <url>`, then `/mcp` to sign in.
   - Codex: `codex mcp add badumching --url <url>`, then `codex mcp login badumching`.

To try it locally through a tunnel: `npm run dev`, point ngrok or `cloudflared tunnel --url` at its port (5173), and
start the server with `PUBLIC_URL` set to the tunnel address. Vite passes `/mcp` to the server on port 3000. Supabase's
Site URL must be the tunnel address while you test the sign-in.

The server holds no secret key: it reads and writes with each caller's own sign-in, so row security keeps every
planner to its owner. Calendar meetings are as fresh as
your last visit to the web app.

---

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
