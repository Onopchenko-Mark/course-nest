FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
# Alpine fixes published since the base image was built
RUN apk upgrade --no-cache
ENV NODE_ENV=production
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# The code stays root-owned and read-only; only profile pictures are written. In production a
# named volume is mounted on images/profiles: Docker fills an empty named volume from the image
# (files and owner), so a fresh one starts with defaultAvatar.png and is writable by node.
RUN chown node:node images/profiles
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "src/index.js"]
