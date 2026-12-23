# Build the web files, then keep only what the server needs.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# The media worker is only needed at run time
RUN MEDIASOUP_SKIP_WORKER_PREBUILT_DOWNLOAD=true MEDIASOUP_WORKER_BIN=/bin/true npm ci --no-audit --no-fund
COPY . .
RUN npx vite build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4174 DTL_STORE_PATH=/data/dtl-auth-store.json
COPY package.json package-lock.json ./
# Downloads mediasoup's prebuilt worker for this Linux
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
  && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force \
  && test -x node_modules/mediasoup/worker/out/Release/mediasoup-worker \
  && mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
# The match rules are bundled from source when the server starts
COPY server ./server
COPY shared ./shared
COPY src ./src
COPY vendor ./vendor
COPY tsconfig.json ./
USER node
VOLUME /data
EXPOSE 4174 44400/udp 44400/tcp
HEALTHCHECK --interval=15s --timeout=4s --start-period=20s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4174/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/dtlServer.mjs"]
