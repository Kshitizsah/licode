# Production Dockerfile for hosting the LiCode full-stack Node.js backend
# (Express API + WebSocket live collaboration & interactive terminal + SQLite + native sandboxes)
# Compatible with Render, Railway, Fly.io, and Google Cloud Run.
FROM node:20-bookworm-slim

# Install native language runtimes used by LiCode's isolated execution sandbox
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    gcc \
    g++ \
    libc6-dev \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
