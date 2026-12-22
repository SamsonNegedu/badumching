#!/usr/bin/env bash
# Boots the MCP image the way compose runs it: healthy, and refusing /mcp.
# Usage: scripts/mcp-smoke.sh <image>
set -euo pipefail
IMAGE=$1
NAME=badumching-mcp-smoke-$$
PORT=${PORT:-18081}
trap 'docker rm -f "$NAME" "$NAME-web" >/dev/null 2>&1; docker network rm "$NAME-net" >/dev/null 2>&1 || true' EXIT
fail() { echo "FAIL: $1"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }
url="http://127.0.0.1:$PORT"

docker run -d --name "$NAME" -p "$PORT:3000" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  -e SUPABASE_URL=https://example.supabase.co -e SUPABASE_PUBLISHABLE_KEY=sb_publishable_smoke \
  -e PUBLIC_URL=https://mcp.example.com -e TZ=Europe/London "$IMAGE" >/dev/null
for _ in $(seq 1 30); do curl -fs "$url/health" >/dev/null && break; sleep 1; done
curl -fs "$url/health" | grep -q '"configured":true' || fail "not healthy"; echo "ok: healthy"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$url/mcp")" = 401 ] || fail "/mcp open without a token"; echo "ok: /mcp needs sign-in"
# The web image passes the MCP paths through, so both share one address.
if [ -n "${WEB_IMAGE:-}" ]; then
  docker network create "$NAME-net" >/dev/null
  docker network connect --alias badumching-mcp "$NAME-net" "$NAME"
  docker run -d --name "$NAME-web" --network "$NAME-net" -p "$((PORT + 1)):8080" "$WEB_IMAGE" >/dev/null
  web="http://127.0.0.1:$((PORT + 1))"
  for _ in $(seq 1 30); do curl -fs "$web/" >/dev/null && break; sleep 1; done
  [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$web/mcp")" = 401 ] || fail "/mcp not proxied"
  curl -fs "$web/.well-known/oauth-protected-resource/mcp" | grep -q authorization_servers || fail "metadata not proxied"
  curl -fs "$web/oauth/consent" | grep -q '<div id="root"' || fail "consent page not served"
  echo "ok: web app and MCP share one address"
fi
echo "mcp smoke passed"
