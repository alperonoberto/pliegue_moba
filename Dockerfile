# Un solo contenedor con el servidor y el juego ya construido. Escucha en PORT (2567 si no se indica).
FROM node:22-slim AS base
RUN npm install -g pnpm@10.28.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client/package.json packages/client/
COPY packages/protocol/package.json packages/protocol/
COPY packages/server/package.json packages/server/
COPY packages/sim/package.json packages/sim/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --filter "@pliegue/server..."
COPY packages/sim/src packages/sim/src
COPY packages/protocol/src packages/protocol/src
COPY packages/server/src packages/server/src
COPY --from=build /app/packages/client/dist packages/client/dist
WORKDIR /app/packages/server
USER node
EXPOSE 2567
CMD ["node", "--import", "tsx", "src/index.ts"]
