# syntax=docker/dockerfile:1.7
# aMaze API: stores projects and trials in the "amaze" database. Node runs the TypeScript directly.
ARG NODE_IMAGE=node:22.23.3-alpine3.23
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_IMAGE}
RUN addgroup -S -g 10001 altvivo && adduser -S -D -H -u 10001 -G altvivo -s /sbin/nologin altvivo
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY migrations ./migrations
COPY src ./src
USER 10001:10001
EXPOSE 8090
CMD ["node", "src/index.ts"]
