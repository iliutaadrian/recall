#!/bin/bash
# Build the Recall image locally on this Mac, ship it to the homelab over SSH,
# and (re)start the stack. No registry — uses `docker save | scp | docker load`.
#
#   ./deploy.sh          # build + deploy the app
#
# Content (all decks/*.json + media, recursively) is baked into the image AND
# bind-mounted from ${REMOTE_PATH}/decks so it can be edited live on the homelab.
# Progress lives at ${REMOTE_PATH}/data/state.json (./data bind-mounted to /data).
# Both decks/ and data/ are the homelab's source of truth: this script SEEDS each
# on first deploy (if absent) and never overwrites an existing copy afterward.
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
  ssh "$HOMELAB_HOST" "mkdir -p ${REMOTE_PATH}/data"   # data/ holds state.json; never overwritten
  scp "$tar" "${HOMELAB_HOST}:/tmp/"
  scp "$COMPOSE_FILE" "${HOMELAB_HOST}:${REMOTE_PATH}/"

  # Seed editable content on first deploy only; never clobber homelab edits afterward.
  if ssh "$HOMELAB_HOST" "test -d ${REMOTE_PATH}/decks"; then
    echo "▶ ${REMOTE_PATH}/decks exists — leaving homelab content untouched"
  else
    echo "▶ seeding ${REMOTE_PATH}/decks (first deploy: JSON + media)..."
    scp -rq decks "${HOMELAB_HOST}:${REMOTE_PATH}/decks"
    ssh "$HOMELAB_HOST" "rm -f ${REMOTE_PATH}/decks/state.json"  # progress lives in data/, not decks/
  fi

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
