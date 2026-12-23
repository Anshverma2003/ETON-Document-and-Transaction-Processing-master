# ── Build stage ────────────────────────
FROM node:22-slim AS build

WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm ci

# Copy source code
COPY tsconfig.json ./
COPY server.ts app.ts ./
COPY api/ ./api/
COPY application/ ./application/
COPY utilities/ ./utilities/
COPY infrastructure/ ./infrastructure/

# Build TypeScript
RUN npx tsc

# ── Production stage ────────────────────
FROM node:22-slim

WORKDIR /app

# Install production dependencies only
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled code from build stage
COPY --from=build /app/dist/ ./dist/

# Environment variables
ENV NODE_ENV=production
ENV PORT=8000

EXPOSE 8000

# Start the server
CMD ["node", "dist/server.js"]
