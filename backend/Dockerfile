FROM node:22-alpine AS base
WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY backend/package.json ./backend/

RUN npm install --workspace=packages/shared --workspace=backend

COPY packages/shared ./packages/shared
COPY backend ./backend

RUN npm run build --workspace=packages/shared
RUN npx prisma generate --schema=backend/prisma/schema.prisma
RUN npm run build --workspace=backend

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -g 1001 -S nodejs && adduser -S nodeuser -u 1001
COPY --from=base /app/node_modules ./node_modules
COPY --from=base /app/packages/shared ./packages/shared
COPY --from=base /app/backend/dist ./backend/dist
COPY --from=base /app/backend/prisma ./backend/prisma
COPY --from=base /app/backend/package.json ./backend/package.json

USER nodeuser
EXPOSE 4000
CMD ["node", "backend/dist/server.js"]
