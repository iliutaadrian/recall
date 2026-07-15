#!/bin/bash
# Build the Recall image locally on this Mac, ship it to the homelab over SSH,
# and (re)start the stack. No registry — uses `docker save | scp | docker load`.
#
#   ./deploy.sh          # ship state.json into the volume (first deploy), then deploy the app
#   ./deploy.sh app      # deploy the app only (skip seeding state.json)
#   ./deploy.sh state    # seed /data/state.json from the local state.json only
#
# Content (decks/) is baked into the image; state.json is seeded into the volume
# once and then persists there. Re-running `state` OVERWRITES homelab progress.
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

LOCAL_STATE="decks/state.json"
VOLUME="${APP_NAME}_recall-data"        # compose-prefixed named volume (project_volume)
STATE_UID="1000:1000"                   # node:22-slim "node" user owns /data
# ──────────────────────────────────────────────────────────────────────────────

cd "$(dirname "$0")"
WORKDIR="$(pwd)"

# ── STATE: copy local state.json into the production volume ───────────────────
push_state() {
  [ -f "$LOCAL_STATE" ] || { echo "✗ $LOCAL_STATE not found locally" >&2; exit 1; }
  local size; size="$(du -h "$LOCAL_STATE" | cut -f1)"
  echo "▶ shipping $LOCAL_STATE ($size) → ${HOMELAB_HOST}:/tmp/recall-state.json"
  scp "$LOCAL_STATE" "${HOMELAB_HOST}:/tmp/recall-state.json"
  echo "▶ stopping web, copying into volume ${VOLUME}..."
  ssh "$HOMELAB_HOST" bash -s <<EOF
    set -e
    docker volume create ${VOLUME} >/dev/null
    if [ -d "${REMOTE_PATH}" ]; then (cd ${REMOTE_PATH} && docker compose stop web || true); fi
    docker run --rm -v ${VOLUME}:/data -v /tmp:/src alpine \
      sh -c "cp /src/recall-state.json /data/state.json && chown ${STATE_UID} /data/state.json"
    rm -f /tmp/recall-state.json
EOF
  echo "✓ state.json copied to ${VOLUME}:/data/state.json on ${HOMELAB_HOST}"
}

# ── APP: build, ship, and (re)start the stack ─────────────────────────────────
deploy_app() {
  echo "▶ building ${IMAGE} for ${PLATFORM}..."
  docker build --platform "$PLATFORM" -t "$IMAGE" "$WORKDIR"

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

case "${1:-all}" in
  state) push_state ;;
  app)   deploy_app ;;
  all)   push_state; deploy_app ;;
  *) echo "usage: $0 [all|app|state]" >&2; exit 1 ;;
esac
