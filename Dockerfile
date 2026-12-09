# Production Dockerfile for hosting the full-stack LiCode platform
# (React SPA + Express API + WebSockets + SQLite WAL + Python/C/C++/JS/TS sandbox)
# Compatible with Render, Railway, Fly.io, and Google Cloud Run.
FROM node:22-bookworm-slim

# Install native toolchains for better-sqlite3 and LiCode's isolated execution sandbox
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    gcc \
    g++ \
    make \
    libc6-dev \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build && mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.ts"]
