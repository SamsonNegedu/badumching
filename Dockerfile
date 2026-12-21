# syntax=docker/dockerfile:1
# Bundle the static app on the build machine's own platform (the output is platform-free), then serve it with
# Caddy. The last stage has no RUN, so the arm64 image needs no emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
# Supabase settings are public and baked in at build time; pass them as build args. Leave them out for no sync.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm run build
# Caddy's state dirs, owned by the runtime user so a fresh volume inherits them.
RUN mkdir -p /out/data /out/config && chown -R 65532:65532 /out

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
COPY --from=build --chown=65532:65532 /out/data /data
COPY --from=build --chown=65532:65532 /out/config /config
# :8080 plain HTTP behind a tunnel or proxy (Selfhostly). Set SITE_ADDRESS to a domain for Caddy's own HTTPS.
ENV SITE_ADDRESS=:8080 XDG_DATA_HOME=/data XDG_CONFIG_HOME=/config
EXPOSE 8080
USER 65532:65532
