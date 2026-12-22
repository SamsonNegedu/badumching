# Harness config

Read by the harness SDLC skills (`implement`, `verify`, `review-gate`, `commit`, `pr`, `implement-loop`, `release`). Keep each value to one line; point at a file for anything longer.

## Repo

- Base branch: `main` (origin `SamsonNegedu/badumching`; upstream `sdras/badumching`, never push there)
- Branch name: `<type>/<issue-number>-<slug>`; otherwise `<type>/<slug>`
- Commit style: `type(scope): imperative summary (#ISSUE)`; scopes: board, goals, sync, agent, today, ui, deploy
- Writing rules: none

## Tracker

- Kind: GitHub Issues
- Team or project: `SamsonNegedu/badumching`
- States: start = assign + label `in-progress`; finish = PR open (`Closes #n`); closing is human
- Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`
- Implement loop methodology: default

## Specs and domain docs

- Specs: `docs/specs/<feature>.md` (criteria `AC-n`, tickets cite them); first spec `docs/specs/reward-board.md`
- Product and design: `PRODUCT.md`, `DESIGN.md` at the root
- Glossary: none yet (PRODUCT.md "Terminology" lists terms); ADRs: `docs/adr/`

## Commands

Run from the repo root unless noted. Touched-files forms preferred.

- Format: none (no formatter installed)
- Lint: `npx oxlint <files>`
- Typecheck or build: `npm run build`
- Unit tests (one file): `npx vitest run <file> --maxWorkers=2`
- Full local CI: `npm run lint && npm run build && npm test` (no GitHub Actions)
- MCP server (from `server/`): `npm run typecheck && npm test && npm run build`
- Heavy-command limits: `--maxWorkers=2` for vitest

## Worktrees and servers

- Issue worktree: `git worktree add` under `.claude/worktrees/<issue>`
- Dev server: `npm run dev`, http://localhost:5173, user may run it
- Second server for a worktree: `dev-server.sh start <name> -- npm run dev` (picks a free port)

## Verify

- UI: http://localhost:5173; browser order Claude in Chrome, Playwright MCP, none
- Test account: none needed; app works signed out on localStorage. Sync needs the user's Supabase project (README).
- Special data or scratch env: none
- API or CLI: none (browser app); WebMCP tools are covered by `src/webmcp.test.ts`

## Review and ship

- Review record: harness default
- Extra review lanes: design changes checked against `DESIGN.md`
- PR screenshots host: `pr-assets` orphan branch
- CI on PRs: no (local full CI is the gate)

## Deploy

- Target: Selfhostly (plugin `deploy-selfhostly`, skill `selfhostly`)
- Image: `ghcr.io/samsonnegedu/badumching`, platform `linux/arm64`, Caddy serving `dist` as uid 65532 on :8080
- CI: `.github/workflows/ci.yml` (checks, image + smoke, publish `latest`, deploy hook)
- Smoke: `scripts/docker-smoke.sh <image>`
- Selfhostly: repo variables `SELFHOSTLY_URL`, `SELFHOSTLY_APP_ID`, `SELFHOSTLY_NODE_ID`; secret `SELFHOSTLY_DEPLOY_TOKEN`; build variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

## Project skills

- impeccable: design and UI work under DESIGN.md / PRODUCT.md
- supabase-server: Supabase schema, storage and edge functions
