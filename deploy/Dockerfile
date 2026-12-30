FROM node:24-slim AS source
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages packages
COPY apps apps

FROM source AS build
RUN pnpm install --frozen-lockfile --filter "@angelia/dashboard..."
RUN pnpm --filter @angelia/dashboard build

# Caddy, with the built page in it.
FROM caddy:2 AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/dashboard/dist /srv

# The API and the worker. They share an image and differ in the command.
FROM source AS server
RUN pnpm install --frozen-lockfile --prod --filter "@angelia/api..." --filter "@angelia/worker..."
USER node
CMD ["node", "apps/api/src/index.ts"]
