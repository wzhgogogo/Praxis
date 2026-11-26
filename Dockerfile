FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json tsconfig.container.json tsconfig.web.json ./
COPY src ./src
RUN ./node_modules/.bin/tsc -p tsconfig.container.json \
    && ./node_modules/.bin/tsc -p tsconfig.web.json --noEmit false --outDir dist/web/browser \
    && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ARG PRAXIS_APP_SHA
ENV PRAXIS_APP_SHA=${PRAXIS_APP_SHA}
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 PRAXIS_WRITE_READ_ARTIFACTS=0
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY web-skills ./web-skills
USER node
EXPOSE 3000
CMD ["node", "dist/server/local-web-server.js"]
