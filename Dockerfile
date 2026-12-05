# LocalPhoolwala — one container: API + customer shop + admin portal (chosen by host name, see backend/src/web.js)
# Build:  docker compose -f deploy/docker/compose.yml build

# ---- 1. Build the two web apps ----
FROM node:22-alpine AS web
WORKDIR /src
COPY customer-web/package.json customer-web/package-lock.json customer-web/
COPY admin-web/package.json admin-web/package-lock.json admin-web/
RUN npm --prefix customer-web ci && npm --prefix admin-web ci
COPY customer-web customer-web
COPY admin-web admin-web
RUN npm --prefix customer-web run build && npm --prefix admin-web run build

# ---- 2. API with the built apps ----
FROM node:22-alpine
ENV NODE_ENV=production PORT=5050 WEB_DIST=/app/web TZ=Asia/Kolkata
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY backend ./
COPY --from=web /src/customer-web/dist /app/web/shop
COPY --from=web /src/admin-web/dist /app/web/admin
# Photos live outside the image (a mounted folder), so they survive rebuilds
RUN mkdir -p /app/backend/uploads && chown -R node:node /app/backend/uploads
USER node
EXPOSE 5050
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5050/api/config >/dev/null || exit 1
CMD ["node", "src/index.js"]
