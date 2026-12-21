FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATABASE_REQUIRED=true STATIC_DIR=/app/static
# Reboost's one-time allocation. Trading still requires explicit PAYOUTS_ENABLED=true.
ENV USE_DEV_WALLET_FOR_MINT=FPxJZH3trYZrnw8Ug3J4Hq3c5ceVpEezHsi6w4YRpump
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json server.mjs ./
COPY lib lib
RUN node -e "import('./lib/chain.mjs').catch(e=>{console.error(e.message);process.exit(1)})"
RUN mkdir /app/static && chown node:node /app/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=60s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node","server.mjs"]
