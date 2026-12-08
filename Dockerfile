FROM node:24-bookworm-slim AS build
WORKDIR /service
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@11.25.0 && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
RUN pnpm prune --prod

FROM node:24-bookworm-slim AS runtime
WORKDIR /service
ENV NODE_ENV=production
COPY --from=build --chown=node:node /service/node_modules ./node_modules
COPY --from=build --chown=node:node /service/package.json ./package.json
COPY --from=build --chown=node:node /service/server ./server
COPY --from=build --chown=node:node /service/db ./db
COPY --from=build --chown=node:node /service/scripts ./scripts
COPY --from=build --chown=node:node /service/dist ./dist
USER node
CMD ["node","server/main.js"]
