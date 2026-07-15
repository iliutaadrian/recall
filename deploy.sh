#!/bin/bash
# Build the Recall image locally on this Mac, ship it to the homelab over SSH,
# and (re)start the stack. No registry — uses `docker save | scp | docker load`.
#
#   ./deploy.sh          # build + deploy the app
#
# Content (decks/) is baked into the image. Progress (state.json) is the
# homelab's source of truth: it lives at ${REMOTE_PATH}/state.json (bind-mounted
# to /data/state.json) and is never overwritten by this script.
set -euo pipefail

# ── CONFIG ───────────────────────────────────────────────────────────────────
USERNAME="iliutaadrian"
APP_NAME="recall"
HOMELAB_HOST="homelab"                 # ~/.ssh/config alias
REMOTE_PATH="/DATA/Sites/${APP_NAME}"
PLATFORM="linux/amd64"                  # homelab arch (this Mac is arm64 → cross-build)
COMPOSE_FILE="docker-compose.yml"
WEB_PORT="8790"                         # host port → container :8790
IMAGE="${USERNAME}/${APP_NAME}:latest"
# ──────────────────────────────────────────────────────────────────────────────

# Run from the repo root.

# ── APP: build, ship, and (re)start the stack ─────────────────────────────────
deploy_app() {
  echo "▶ building ${IMAGE} for ${PLATFORM}..."
  docker build --platform "$PLATFORM" -t "$IMAGE" .

  local tar="${APP_NAME}.tar"
  echo "▶ saving ${IMAGE} → ${tar}"
  docker save -o "$tar" "$IMAGE"

  echo "▶ transferring to ${HOMELAB_HOST}:${REMOTE_PATH}..."
  ssh "$HOMELAB_HOST" "mkdir -p ${REMOTE_PATH}"
  scp "$tar" "${HOMELAB_HOST}:/tmp/"
  scp "$COMPOSE_FILE" "${HOMELAB_HOST}:${REMOTE_PATH}/"

  echo "▶ deploying on ${HOMELAB_HOST}..."
  ssh "$HOMELAB_HOST" bash -s <<EOF
    set -e
    docker load -i /tmp/${tar} && rm -f /tmp/${tar}
    cd ${REMOTE_PATH}
    WEB_PORT=${WEB_PORT} docker compose up -d
EOF
  rm -f "$tar"
  echo "✓ deployed to ${HOMELAB_HOST}:${REMOTE_PATH} (http://${HOMELAB_HOST}:${WEB_PORT})"
}

deploy_app
