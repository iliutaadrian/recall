# Recall — single Node/Express image. Serves the client app (app/public/),
# assembles decks.json from decks/ (baked in), serves media, owns /data/state.json.
# Mirrors the repo layout: /app/app (code) + /app/decks (content).
FROM node:22-slim
WORKDIR /app

# deps first (layer cache)
COPY app/package.json app/package-lock.json ./app/
RUN cd app && npm ci --omit=dev

# app code + content (content ships with the image; a new deploy = new content)
COPY app/ ./app/
COPY decks/ ./decks/

ENV NODE_ENV=production \
    PORT=8790 \
    STATE_FILE=/data/state.json
EXPOSE 8790
VOLUME /data
CMD ["node", "app/server.js"]
