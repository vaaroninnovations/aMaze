# syntax=docker/dockerfile:1.7
# ==============================================================================
# aMaze Behavioral Neuroscience Suite - static web app
#
# Build: Node 22 LTS (Node 20 reached end-of-life in April 2026).
# Serve: unprivileged nginx on :8080, behind a reverse proxy that handles HTTPS
#        and access. See DEPLOYMENT.md.
#
#   docker build --build-arg VITE_TRACKING_API_URL=https://... -t amaze .
# ==============================================================================
ARG NODE_IMAGE=node:22.23.3-alpine3.23
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30.6-alpine

# ------------------------------------------------------------------ build ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Public build-time settings, baked into the bundle.
ARG VITE_ALTVIVO_API_URL=https://api.altvivo.bio
ARG VITE_ALTVIVO_HOME_URL=https://altvivo.bio
ARG VITE_TRACKING_API_URL=
ENV VITE_ALTVIVO_API_URL=${VITE_ALTVIVO_API_URL} \
    VITE_ALTVIVO_HOME_URL=${VITE_ALTVIVO_HOME_URL} \
    VITE_TRACKING_API_URL=${VITE_TRACKING_API_URL}
RUN npm run build

# ---------------------------------------------------------------- runtime ----
FROM ${NGINX_IMAGE}
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
