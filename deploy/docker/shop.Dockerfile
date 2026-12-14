FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/shop/package.json apps/shop/
RUN pnpm install --frozen-lockfile --filter @salonlive/shared --filter @salonlive/shop

COPY packages/shared packages/shared
COPY apps/shop apps/shop
RUN pnpm --filter @salonlive/shared build && pnpm --filter @salonlive/shop build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NITRO_HOST=0.0.0.0
ENV NITRO_PORT=3000

COPY --from=build /app/apps/shop/.output /app/.output

RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app

EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", ".output/server/index.mjs"]
