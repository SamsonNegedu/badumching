#!/usr/bin/env bash
# Boots the production image the way compose runs it and checks what a deploy depends on.
# Usage: scripts/docker-smoke.sh <image>
set -euo pipefail
IMAGE=${1:-badumching:smoke}
NAME=badumching-smoke-$$
PORT=${PORT:-18080}
cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$NAME-data" "$NAME-config" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() { echo "FAIL: $1"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }
url="http://127.0.0.1:$PORT"

docker run -d --name "$NAME" -p "$PORT:8080" --read-only --tmpfs /tmp \
  -v "$NAME-data:/data" -v "$NAME-config:/config" \
  --cap-drop ALL --security-opt no-new-privileges:true "$IMAGE" >/dev/null
for _ in $(seq 1 30); do curl -fs "$url/" >/dev/null && break; sleep 1; done
curl -fs "$url/" | grep -q '<div id="root"' || fail "app not served"; echo "ok: boots read-only, non-root, no caps"

[ "$(docker exec "$NAME" id -u)" = 65532 ] || fail "runs as root"; echo "ok: runs as 65532"

curl -fs "$url/goal/some-goal-1234abcd" | grep -q '<div id="root"' || fail "deep link not served"; echo "ok: deep links serve the app"

cc=$(curl -fsI "$url/today" | tr -d '\r' | awk -F': ' 'tolower($1)=="cache-control"{print $2}')
[ "$cc" = no-cache ] || fail "page Cache-Control is '$cc', want no-cache"; echo "ok: page is never cached"

asset=$(curl -fs "$url/" | grep -oE '/assets/[^"]+\.js' | head -1)
curl -fsI "$url$asset" | grep -qi 'immutable' || fail "assets not cached immutable"; echo "ok: assets cached for a year"

curl -fs "$url/manifest.webmanifest" | grep -q '"display": "standalone"' || fail "manifest"; echo "ok: manifest"
curl -fs "$url/sw.js" | grep -q 'unregister' || fail "service worker kill switch missing"; echo "ok: sw.js kill switch"

if docker logs "$NAME" 2>&1 | grep -qE '"level":"(error|fatal|panic)"'; then fail "errors in the log"; fi
echo "ok: no errors in the log"
echo "docker smoke passed"
