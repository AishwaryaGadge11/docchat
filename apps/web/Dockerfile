# Build + serve the Next.js web app. Built from the repo root context.
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace=@pdf-ai/web --workspace=@pdf-ai/shared --include-workspace-root
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
# NEXT_PUBLIC_* is inlined at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN npm run build --workspace @pdf-ai/web

WORKDIR /app/apps/web
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "run", "start"]
