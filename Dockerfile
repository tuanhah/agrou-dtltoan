# ======================================
# STAGE 1: BUILD FRONTEND
# ======================================
FROM node:24-bookworm-slim AS web-build

WORKDIR /app

COPY package.json package-lock.json ./

RUN MEDIASOUP_SKIP_WORKER_PREBUILT_DOWNLOAD=true \
    MEDIASOUP_WORKER_BIN=/bin/true \
    npm ci --no-audit --no-fund

COPY . .

RUN npx vite build


# ======================================
# STAGE 2: BUILD MEDIASOUP
# ======================================
FROM node:24-bookworm-slim AS production-deps

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      ca-certificates \
      build-essential \
      python3 \
      python3-pip \
      python3-venv \
      git \
      pkg-config && \
    rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/mediasoup-build

ENV PATH="/opt/mediasoup-build/bin:${PATH}"

COPY package.json package-lock.json ./

RUN MEDIASOUP_SKIP_WORKER_PREBUILT_DOWNLOAD=true \
    npm ci --omit=dev --no-audit --no-fund && \
    npm cache clean --force

RUN test -x \
    node_modules/mediasoup/worker/out/Release/mediasoup-worker


# ======================================
# STAGE 3: PRODUCTION RUNTIME
# ======================================
FROM node:24-bookworm-slim AS production

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4174 \
    DTL_STORE_PATH=/data/dtl-auth-store.json

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      ca-certificates \
      libstdc++6 \
      libgcc-s1 \
      libssl3 && \
    rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

COPY --from=production-deps \
    /app/node_modules ./node_modules

COPY --from=web-build /app/dist ./dist

COPY server ./server
COPY shared ./shared
COPY src ./src
COPY vendor ./vendor
COPY tsconfig.json ./

RUN mkdir -p /data && chown node:node /data

USER node

VOLUME /data

EXPOSE 4174
EXPOSE 44400/udp
EXPOSE 44400/tcp

HEALTHCHECK --interval=15s --timeout=4s --start-period=20s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4174/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "server/dtlServer.mjs"]
