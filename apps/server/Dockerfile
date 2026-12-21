FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY apps/server/package.json ./apps/server/
RUN npm install --workspace=apps/server --include-workspace-root=false
COPY apps/server ./apps/server
RUN npm --workspace=apps/server run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY apps/server/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/server/dist ./dist
COPY --from=builder /app/apps/server/migrations ./migrations
EXPOSE 8080
CMD ["node", "dist/src/main.js"]
