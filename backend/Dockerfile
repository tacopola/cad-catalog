FROM node:24.22.1-alpine
WORKDIR /app
ENV NODE_ENV=production

# npm 11, same as the lock file
RUN npm install -g npm@11
COPY package.json package-lock.json ./
# tsx runs the TypeScript directly (same as the reference app), so no build step
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts
COPY tsconfig.json drizzle.config.ts ./

USER node
EXPOSE 3000
# Migrations run separately before a new version starts: npm run db:migrate
CMD ["npm", "start"]
