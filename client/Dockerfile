# The build emits Next.js's standalone server, which carries only the files it needs at
# runtime, so the final stage needs no npm install.

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Next.js inlines NEXT_PUBLIC_ values into the bundle at build time, so they are build args
# and an image works only for the API host it was built with.
ARG NEXT_PUBLIC_SERVER_URL
ARG NEXT_PUBLIC_SOCKET_URL
# "true" shows the demo sign-in buttons on the login page
ARG NEXT_PUBLIC_DEMO
# Optional: the site's own URL for link previews and the sitemap (default: the API's URL
# without "api.", see src/utils/siteUrl.ts)
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
# Alpine fixes published since the base image was built. The standalone server needs only
# node, so npm and corepack go
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# The code stays root-owned and read-only; Next.js writes only its cache
RUN mkdir .next/cache && chown node:node .next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3000/ || exit 1
CMD ["node", "server.js"]
