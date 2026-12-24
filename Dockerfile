# syntax=docker/dockerfile:1

# =============================================================================
# Stage 1: Build Custom PDF.js Generic Viewer
# =============================================================================
FROM node:24-alpine AS builder

WORKDIR /app

# Install dependencies first for optimal Docker layer caching
COPY package.json package-lock.json ./
RUN npm ci

# Copy required source files for `gulp generic`
COPY gulpfile.mjs pdfjs.config LICENSE ./
COPY docs/templates/layout.js ./docs/templates/layout.js
COPY src ./src
COPY web ./web
COPY l10n ./l10n
COPY external ./external
COPY examples/custom-host-demo ./examples/custom-host-demo

# Build production generic viewer (output: /app/build/generic)
RUN npx gulp generic

# =============================================================================
# Stage 2: Serve Static Bundle with Non-Root Nginx
# =============================================================================
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime

USER nginx

# Remove default site config and apply custom PDF.js config
COPY --chown=nginx:nginx docker/nginx.conf /etc/nginx/conf.d/default.conf

# Copy built production viewer (/build + /web) and Frontend Host Demo
COPY --from=builder --chown=nginx:nginx /app/build/generic/ /usr/share/nginx/html/
COPY --from=builder --chown=nginx:nginx /app/examples/custom-host-demo/ /usr/share/nginx/html/examples/custom-host-demo/

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
