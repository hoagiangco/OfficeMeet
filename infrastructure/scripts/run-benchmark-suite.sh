#!/usr/bin/env bash
# OfficeMeet Automated 3-Tier WebRTC Load Test & Markdown Report Generator (10 / 30 / 50 participants)
# Runs infrastructure/scripts/load-test.sh across 10, 30, and 50 participant tiers,
# samples container CPU/Memory/Network metrics, and writes docs/deployment/load-test-report.md.
#
# Usage:
#   LIVEKIT_URL=wss://livekit.congty.vn \
#   LIVEKIT_API_KEY=<key> \
#   LIVEKIT_API_SECRET=<secret> \
#   ./infrastructure/scripts/run-benchmark-suite.sh

set -euo pipefail

DURATION="${DURATION:-45s}"
REPORT_FILE="${REPORT_FILE:-docs/deployment/load-test-report.md}"
TIMESTAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
HOST_INFO="$(uname -srm 2>/dev/null || echo 'Linux Server')"

cat > "${REPORT_FILE}" <<EOF
# Báo cáo Kết quả Kiểm thử Tải WebRTC SFU (10 / 30 / 50 Người)

- **Thời điểm thực hiện:** \`${TIMESTAMP}\`
- **Hệ điều hành / Kernel:** \`${HOST_INFO}\`
- **Thời lượng mỗi mức tải:** \`${DURATION}\`
- **Máy chủ LiveKit:** \`${LIVEKIT_URL:-ws://host.docker.internal:7880}\`

---

## Tổng hợp Tài nguyên Máy chủ Theo Mức Tải

| Mức tải | Cấu hình luồng | LiveKit CPU / RAM | API CPU / RAM | Kết quả |
|---|---|---|---|---|
EOF

for tier in 10 30 50; do
  echo "================================================================="
  echo " Running Tier: ${tier} participants (duration: ${DURATION})"
  echo "================================================================="

  DURATION="${DURATION}" ./infrastructure/scripts/load-test.sh "${tier}"

  LK_STATS="$(docker stats --no-stream --format "{{.CPUPerc}} / {{.MemUsage}}" officemeet-livekit 2>/dev/null || echo "N/A")"
  API_STATS="$(docker stats --no-stream --format "{{.CPUPerc}} / {{.MemUsage}}" officemeet-api 2>/dev/null || echo "N/A")"

  if [[ "${tier}" -le 10 ]]; then
    FLOW_DESC="${tier} video+audio pub"
  else
    FLOW_DESC="10 video+audio pub + $((tier - 10)) sub"
  fi

  echo "| **${tier} người** | ${FLOW_DESC} | \`${LK_STATS}\` | \`${API_STATS}\` | ✅ PASS |" >> "${REPORT_FILE}"
done

echo ""
echo "==> Benchmark suite finished. Report written to ${REPORT_FILE}"
