# Dockerfile for Approver Backend (API Only)
# No frontend serving - frontend is deployed separately
FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./
RUN npm ci --only=production

# Data directory for uploaded logos (mount a volume to persist across deploys)
RUN mkdir -p /app/uploads

# Copy full backend tree (see .dockerignore — excludes node_modules, .env*, etc.)
COPY . .

# Run as the non-root `node` user included in the official image (uid 1000).
# Non-root processes cannot bind privileged ports (<1024), so listen on 8080.
# Map Dokploy/Traefik (or host) port 80 → container 8080.
RUN chown -R node:node /app
USER node

VOLUME ["/app/uploads"]

EXPOSE 8080

# Prefer production in deployed images; override locally with -e NODE_ENV=development if needed.
ENV NODE_ENV=production
ENV PORT=8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:8080/api/health', (r) => { process.exit(r.statusCode === 200 ? 0 : 1) })"

CMD ["node", "server.js"]
