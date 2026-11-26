#!/usr/bin/env bash
# OfficeMeet WebRTC SFU Load Testing Script (10 / 30 / 50 participants)
# Uses official livekit/livekit-cli Docker image to simulate publishers & subscribers.
#
# Usage:
#   ./infrastructure/scripts/load-test.sh 10
#   ./infrastructure/scripts/load-test.sh 30
#   ./infrastructure/scripts/load-test.sh 50

set -euo pipefail

PARTICIPANTS="${1:-10}"
LIVEKIT_URL="${LIVEKIT_URL:-ws://host.docker.internal:7880}"
LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-devkey}"
LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-devsecret_change_me_min_32_characters}"
ROOM_NAME="loadtest-${PARTICIPANTS}p"
DURATION="${DURATION:-60s}"

# Typical meeting ratio: up to 10 active video publishers + remaining audio/subscribers
if [ "$PARTICIPANTS" -le 10 ]; then
  VIDEO_PUBLISHERS="$PARTICIPANTS"
  SUBSCRIBERS=0
else
  VIDEO_PUBLISHERS=10
  SUBSCRIBERS=$((PARTICIPANTS - 10))
fi

echo "==> Running OfficeMeet SFU Load Test: ${PARTICIPANTS} total (${VIDEO_PUBLISHERS} video publishers, ${SUBSCRIBERS} subscribers) in room ${ROOM_NAME} for ${DURATION}"

docker run --rm \
  livekit/livekit-cli:latest \
  load-test \
  --url "${LIVEKIT_URL}" \
  --api-key "${LIVEKIT_API_KEY}" \
  --api-secret "${LIVEKIT_API_SECRET}" \
  --room "${ROOM_NAME}" \
  --video-publishers "${VIDEO_PUBLISHERS}" \
  --audio-publishers "${VIDEO_PUBLISHERS}" \
  --subscribers "${SUBSCRIBERS}" \
  --video-resolution medium \
  --duration "${DURATION}"
