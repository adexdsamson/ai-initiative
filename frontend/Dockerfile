# Dockerfile for Approver Frontend (React/Vite - Static Build)
# Builds React app and serves via nginx as non-root
FROM node:18-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./
RUN npm ci

# Copy source. `.env` is baked into the bundle as the default (dev, where no
# runtime env is set). `.env.production` is excluded so it does not override `.env`.
# docker-entrypoint.sh writes /config.js at startup; a non-empty container env
# value replaces the baked one, and an unset value keeps the baked one.
COPY . .

# Build-args supplied by the pipeline override frontend/.env for this image.
# An empty ARG must not be exported: Vite treats an empty process env as set
# and would ignore the same key in `.env`.
ARG VITE_API_BASE_URL
ARG VITE_PROD
ARG VITE_AD_LOGIN_RSA_PUBLIC_KEY
ARG VITE_VERSION1_URL
RUN if [ -n "$VITE_API_BASE_URL" ]; then export VITE_API_BASE_URL="$VITE_API_BASE_URL"; else unset VITE_API_BASE_URL; fi \
    && if [ -n "$VITE_PROD" ]; then export VITE_PROD="$VITE_PROD"; else unset VITE_PROD; fi \
    && if [ -n "$VITE_VERSION1_URL" ]; then export VITE_VERSION1_URL="$VITE_VERSION1_URL"; else unset VITE_VERSION1_URL; fi \
    && if [ -n "$VITE_AD_LOGIN_RSA_PUBLIC_KEY" ]; then \
         export VITE_AD_LOGIN_RSA_PUBLIC_KEY="$VITE_AD_LOGIN_RSA_PUBLIC_KEY"; \
         printf '%s' "$VITE_AD_LOGIN_RSA_PUBLIC_KEY" > /tmp/vite_ad_login_public_key; \
       elif [ -f .env ]; then \
         val=$(grep -E '^[[:space:]]*VITE_AD_LOGIN_RSA_PUBLIC_KEY=' .env | head -1 | cut -d= -f2- || true); \
         val=$(printf '%s' "$val" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\\(.*\\)'$/\\1/"); \
         printf '%s' "$val" > /tmp/vite_ad_login_public_key; \
       else \
         : > /tmp/vite_ad_login_public_key; \
       fi \
    && npm run build

# Production stage: nginx (non-root)
FROM nginx:1.31.9-alpine

# Drop the default site; we ship our own SPA config.
RUN rm -f /etc/nginx/conf.d/default.conf

# Main nginx.conf without the `user` directive (process already runs as nginx)
# and with pid/temp paths writable by a non-root user.
COPY nginx.main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy built static files
COPY --from=builder /app/dist /usr/share/nginx/html
# Public key captured at build (build-arg or frontend/.env). The entrypoint uses
# it only when VITE_AD_LOGIN_RSA_PUBLIC_KEY is not set on the container.
COPY --from=builder /tmp/vite_ad_login_public_key /etc/nginx/ad-login-public-key

# Deliberately NO `ENV VITE_*` defaults in this stage. On the QA platform the
# image's env list is appended after the deployment's env instead of being
# replaced by it; the entrypoint shell then resolves the LAST (empty) duplicate
# and writes a blank config.js, shadowing correctly configured deploy values.
# Runtime env on the deployment is the single source of truth for config.js.

# Generate /config.js from container env at startup (VITE_API_BASE_URL, VITE_PROD, VITE_VERSION1_URL, …)
COPY docker-entrypoint.sh /docker-entrypoint.sh
# Strip CR so the shebang and nginx configs work when the build context came from Windows.
# Group 0 write lets the nginx user, and an arbitrary platform uid in gid 0, rewrite config.js.
RUN sed -i 's/\r$//' /docker-entrypoint.sh /etc/nginx/nginx.conf /etc/nginx/conf.d/default.conf \
    && chmod 755 /docker-entrypoint.sh \
    && chmod 644 /etc/nginx/ad-login-public-key \
    && mkdir -p /tmp/nginx \
    && chown -R nginx:0 /usr/share/nginx/html \
        /var/cache/nginx \
        /var/log/nginx \
        /etc/nginx/conf.d \
        /tmp/nginx \
    && chmod -R g+rwX /usr/share/nginx/html \
        /var/cache/nginx \
        /var/log/nginx \
        /etc/nginx/conf.d \
        /tmp/nginx

# Non-root cannot bind port 80 — listen on 8080. Map proxy/host 80 → container 8080.
USER nginx

EXPOSE 8080

ENTRYPOINT ["/docker-entrypoint.sh"]
