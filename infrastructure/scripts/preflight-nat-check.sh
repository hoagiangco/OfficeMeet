#!/usr/bin/env bash
# OfficeMeet Corporate NAT & Production Preflight Diagnostic Script
# Verifies DNS records, static public IP, required ports, LiveKit configuration,
# and API/DB health on the Ubuntu server before and after bringing up docker-compose.prod.yml.
#
# Usage:
#   ./infrastructure/scripts/preflight-nat-check.sh [.env.prod]

set -euo pipefail

ENV_FILE="${1:-.env.prod}"
PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0

pass() { echo "  [PASS] $1"; PASS_COUNT=$((PASS_COUNT + 1)); }
warn() { echo "  [WARN] $1"; WARN_COUNT=$((WARN_COUNT + 1)); }
fail() { echo "  [FAIL] $1"; FAIL_COUNT=$((FAIL_COUNT + 1)); }

echo "================================================================="
echo " OfficeMeet – Chẩn đoán hạ tầng mạng NAT & Production Preflight"
echo "================================================================="

if [[ -f "${ENV_FILE}" ]]; then
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  pass "Đã nạp file biến môi trường: ${ENV_FILE}"
else
  warn "Không tìm thấy ${ENV_FILE} – sử dụng biến môi trường hiện tại hoặc giá trị mặc định."
fi

MEET_DOMAIN="${MEET_DOMAIN:-}"
LIVEKIT_DOMAIN="${LIVEKIT_DOMAIN:-}"
TURN_DOMAIN="${TURN_DOMAIN:-}"
PUBLIC_STATIC_IP="${PUBLIC_STATIC_IP:-}"

echo ""
echo "1. Kiểm tra cấu hình LiveKit (infrastructure/livekit/livekit.prod.yaml)"
LIVEKIT_CFG="infrastructure/livekit/livekit.prod.yaml"
if [[ -f "${LIVEKIT_CFG}" ]]; then
  if grep -q "<PUBLIC_STATIC_IP>" "${LIVEKIT_CFG}" || grep -q "<TURN_DOMAIN>" "${LIVEKIT_CFG}"; then
    fail "${LIVEKIT_CFG} vẫn chứa placeholder <PUBLIC_STATIC_IP> hoặc <TURN_DOMAIN>. Hãy chạy ./infrastructure/scripts/init-prod-config.sh trước."
  else
    pass "${LIVEKIT_CFG} đã được điền IP công khai tĩnh và TURN domain."
  fi
else
  fail "Không tìm thấy ${LIVEKIT_CFG}"
fi

echo ""
echo "2. Kiểm tra phân giải DNS (A record)"
check_dns() {
  local domain="$1"
  if [[ -z "${domain}" ]]; then
    warn "Chưa đặt biến domain để kiểm tra DNS."
    return
  fi
  if command -v getent >/dev/null 2>&1; then
    local resolved
    resolved="$(getent ahostsv4 "${domain}" | awk '{print $1}' | head -n 1 || true)"
    if [[ -z "${resolved}" ]]; then
      fail "Không phân giải được DNS IPv4 cho ${domain}"
    elif [[ -n "${PUBLIC_STATIC_IP}" && "${resolved}" == "${PUBLIC_STATIC_IP}" ]]; then
      pass "DNS ${domain} -> ${resolved} (khớp PUBLIC_STATIC_IP)"
    else
      warn "DNS ${domain} -> ${resolved} (khác PUBLIC_STATIC_IP=${PUBLIC_STATIC_IP:-unset}; bình thường nếu đang dùng Split-horizon DNS nội bộ)"
    fi
  else
    warn "Máy chủ không có lệnh getent để kiểm tra DNS cho ${domain}"
  fi
}

check_dns "${MEET_DOMAIN}"
check_dns "${LIVEKIT_DOMAIN}"
check_dns "${TURN_DOMAIN}"

echo ""
echo "3. Kiểm tra Docker & các cổng mạng bắt buộc (80, 443, 7881, 3478/udp, 5349/tcp, 50000-50400/udp)"
if command -v docker >/dev/null 2>&1; then
  pass "Docker CLI đã cài đặt: $(docker --version)"
else
  fail "Chưa cài đặt Docker"
fi

if command -v ufw >/dev/null 2>&1; then
  UFW_STATUS="$(sudo -n ufw status 2>/dev/null || true)"
  if [[ -n "${UFW_STATUS}" ]]; then
    for port in "80/tcp" "443/tcp" "7881/tcp" "3478/udp" "5349/tcp" "50000:50400/udp"; do
      if echo "${UFW_STATUS}" | grep -q "${port}"; then
        pass "Tường lửa UFW đã mở ${port}"
      else
        warn "Chưa thấy quy tắc UFW tường minh cho ${port}"
      fi
    done
  else
    warn "Không đọc được trạng thái UFW (cần quyền sudo để kiểm tra chi tiết)"
  fi
fi

echo ""
echo "4. Kiểm tra sức khỏe dịch vụ (Health & Prometheus Metrics)"
if command -v curl >/dev/null 2>&1; then
  HEALTH_URL="http://127.0.0.1:4000/api/health"
  if [[ -n "${MEET_DOMAIN}" ]]; then
    HEALTH_URL="https://${MEET_DOMAIN}/api/health"
  fi
  HTTP_CODE="$(curl -sk -o /dev/null -w "%{http_code}" --max-time 5 "${HEALTH_URL}" || echo "000")"
  if [[ "${HTTP_CODE}" == "200" ]]; then
    pass "Endpoint ${HEALTH_URL} phản hồi HTTP 200 OK"
  else
    warn "Endpoint ${HEALTH_URL} chưa phản hồi 200 (mã: ${HTTP_CODE}) – bình thường nếu stack chưa khởi chạy."
  fi
fi

echo ""
echo "================================================================="
echo " TỔNG KẾT PREFLIGHT: ${PASS_COUNT} PASS | ${WARN_COUNT} WARN | ${FAIL_COUNT} FAIL"
echo "================================================================="

if [[ "${FAIL_COUNT}" -gt 0 ]]; then
  exit 1
fi
