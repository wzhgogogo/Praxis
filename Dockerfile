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
RUN apt-get update \
    && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core fonts-ipafont-gothic \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ARG KEENWAY_APP_SHA
ENV KEENWAY_APP_SHA=${KEENWAY_APP_SHA}
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 KEENWAY_WRITE_READ_ARTIFACTS=0
ENV NODE_EXTRA_CA_CERTS=/app/certs/supabase-ca.crt
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY web-skills ./web-skills
COPY deploy/certs/supabase-ca.crt ./certs/supabase-ca.crt
USER node
EXPOSE 3000
CMD ["node", "dist/server/local-web-server.js"]
