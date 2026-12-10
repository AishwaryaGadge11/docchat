# Build + run the Express API. Built from the repo root context.
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
RUN npm ci --workspace=@pdf-ai/api --workspace=@pdf-ai/shared --include-workspace-root
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN npm run build --workspace @pdf-ai/api && npm prune --omit=dev

FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/schema.sql ./apps/api/schema.sql
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/index.js"]
