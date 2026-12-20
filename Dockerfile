# Universo AR: un solo servicio Node sirve la web, el WebSocket de salas y la API de récords.
# El host (Render, Fly.io, Railway…) pone el HTTPS delante: la cámara del teléfono lo exige.

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Récords en /data: montar un disco ahí para que sobrevivan a los reinicios.
ENV PORT=8787 UAR_DATA_FILE=/data/records.json
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
