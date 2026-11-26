# Báo cáo Spike Kỹ thuật & Kịch bản Nghiệm thu Hạ tầng LiveKit (Phase 0 / Chặng 3)

- **Ngày cập nhật:** 26/11/2026
- **Trạng thái:** Đã hoàn tất thiết kế cấu hình & bộ công cụ chẩn đoán; sẵn sàng chạy nghiệm thu thực địa trên máy chủ Ubuntu công ty.
- **Tài liệu liên quan:**
  - [ADR-0001: Công nghệ nền tảng và phạm vi MVP](adr/0001-foundation-and-mvp-decisions.md)
  - [Checklist hạ tầng mạng sau NAT công ty](../deployment/company-nat-checklist.md)
  - [Hướng dẫn triển khai Production & Giám sát](../deployment/production-runbook.md)

---

## 1. Xác minh Giấy phép & Phiên bản (License & Version Pinning)

Toàn bộ thành phần truyền thông thời gian thực của OfficeMeet hoàn toàn **mã nguồn mở, tự vận hành (self-hosted) 100%**, không gọi bất kỳ dịch vụ đám mây bên thứ ba nào:

| Thành phần | Phiên bản cố định | Giấy phép | Vai trò |
|---|---|---|---|
| `livekit/livekit-server` | `v1.8` (Docker image) | **Apache License 2.0** | SFU Media Server + Embedded TURN Server |
| `livekit-server-sdk` | `^2.20.1` (`apps/api`) | **Apache License 2.0** | Ký JWT room token, quản lý room/participant, xác thực webhook |
| `livekit-client` | `^2.25.0` (`apps/web`) | **Apache License 2.0** | WebRTC signaling/media client, simulcast, dynacast, adaptive stream |

> [!NOTE]
> `livekit-server-sdk` được cô lập tuyệt đối bên trong `apps/api/src/modules/media/providers/livekit/livekit.provider.ts` thông qua interface `MediaProvider`. `livekit-client` chỉ được sử dụng trong `apps/web/src/features/media/`.

---

## 2. Quyết định Kiến trúc TURN: Dùng Embedded TURN của LiveKit (Không tách `coturn` ở MVP)

### Phân tích
1. **Quy mô mục tiêu:** 5–10 người/phòng thường xuyên, tối đa 50 người/phòng.
2. **Độ phức tạp vận hành:** Máy chủ đặt tại công ty sau NAT/tường lửa. Nếu chạy thêm một container `coturn` riêng, phải quản lý hai bộ chứng chỉ TLS, hai dải cổng relay UDP và đồng bộ shared secret giữa LiveKit và `coturn`.
3. **Khả năng của LiveKit Embedded TURN:**
   - Hỗ trợ đầy đủ **TURN/UDP (`3478/udp`)** và **TURN/TLS (`5349/tcp`)**.
   - Trong [docker-compose.prod.yml](../../docker-compose.prod.yml) và [Caddyfile](../../infrastructure/caddy/Caddyfile), Caddy tự động xin và gia hạn chứng chỉ Let's Encrypt cho `TURN_DOMAIN` (`turn.congty.vn`), lưu trong volume `caddy_data`. Container `livekit` mount read-only `caddy_data:/caddy-data:ro` để phục vụ TURN/TLS trực tiếp.

### Quyết định
- **Ở quy mô MVP (1 máy chủ Ubuntu, ≤50 người/phòng):** Sử dụng **Embedded TURN của LiveKit**; **không cần cài đặt `coturn` riêng**.
- **Ngưỡng chuyển sang `coturn` độc lập (sau MVP):** Khi mở rộng lên nhiều node LiveKit hoặc cần đặt TURN relay trên một VPS DMZ riêng ngoài mạng công ty.

---

## 3. Cấu hình Mạng Sau NAT Công ty & Giải quyết Vấn đề LAN Loopback

Khi máy chủ Ubuntu đặt trong mạng LAN công ty (ví dụ `192.168.1.50`) đứng sau Router/Firewall có IP công khai tĩnh (ví dụ `203.0.113.10`):

1. **Cấu hình ICE Candidate trên LiveKit ([livekit.prod.yaml](../../infrastructure/livekit/livekit.prod.yaml)):**
   - `rtc.use_external_ip: false`
   - `rtc.node_ip: <PUBLIC_STATIC_IP>`
   - Dải cổng WebRTC UDP: `50000–50400/udp` (400 cổng UDP là dư cho >50 người tham gia đồng thời và khởi động nhanh trên Docker bridge).
   - Cổng dự phòng khi UDP bị chặn: `7881/tcp` (ICE/TCP) và `5349/tcp` (TURN/TLS).
2. **Kết nối từ người dùng bên trong mạng LAN công ty:**
   - **Yêu cầu bắt buộc với IT:** Bật **NAT Hairpinning (NAT Loopback)** cho cả TCP và UDP trên Router biên, hoặc cấu hình **Split-horizon DNS** cho `meet.` và `livekit.` kèm NAT Loopback cho IP công khai `node_ip`.

---

## 4. Giới hạn Trình duyệt Di động (Mobile Browser Matrix)

| Nền tảng / Trình duyệt | Âm thanh & Hình ảnh | Chia sẻ màn hình (`getDisplayMedia`) | PWA / Chạy nền |
|---|---|---|---|
| **Desktop** (Chrome, Edge, Firefox, Safari) | ✅ Đầy đủ (Simulcast + Dynacast) | ✅ Đầy đủ (kèm âm thanh hệ thống/tab trên Chromium) | ✅ Cài đặt PWA qua `manifest.webmanifest` (`192×192`, `512×512`) |
| **Android** (Chrome) | ✅ Đầy đủ | ⚠️ Hạn chế theo phiên bản Android | ✅ Cài đặt PWA tốt; tab nền giữ âm thanh ổn định |
| **iOS / iPadOS** (Safari) | ✅ Đầy đủ (`playsInline`, `autoPlay`) | ❌ **Không hỗ trợ** trên WebKit/Safari iOS (nút Chia sẻ màn hình tự động ẩn/vô hiệu hóa qua kiểm tra `navigator.mediaDevices.getDisplayMedia`) | ⚠️ Khi khóa màn hình hoặc chuyển ứng dụng lâu, iOS có thể tạm dừng camera nhưng giữ luồng micrô |

---

## 5. Quy trình Thực thi & Ma trận Nghiệm thu Thực địa trên Máy chủ Công ty

### Bước 1: Sinh cấu hình tự động & Chạy chẩn đoán Preflight
Trên máy chủ Ubuntu tại công ty:

```bash
# 1. Tự động sinh .env.prod và infrastructure/livekit/livekit.prod.yaml
./infrastructure/scripts/init-prod-config.sh \
  --ip <PUBLIC_STATIC_IP> \
  --meet-domain meet.congty.vn \
  --livekit-domain livekit.congty.vn \
  --turn-domain turn.congty.vn

# 2. Kiểm tra DNS, tường lửa và cấu hình trước khi bật stack
./infrastructure/scripts/preflight-nat-check.sh .env.prod

# 3. Khởi chạy stack production & chạy migration
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api \
  npx prisma migrate deploy --schema /app/packages/database/prisma/schema.prisma

# 4. Chạy lại preflight để xác nhận /api/health trả về HTTP 200
./infrastructure/scripts/preflight-nat-check.sh .env.prod
```

### Bước 2: Bảng ghi nhận kết quả kiểm thử mạng & thiết bị (Điền khi nghiệm thu)

| # | Kịch bản kiểm thử | Mạng truy cập | Giao thức kỳ vọng | Kết quả (`PASS`/`FAIL`) | Ghi chú / Độ trễ |
|---|---|---|---|---|---|
| 1 | 2 máy PC cùng trong mạng LAN công ty | LAN nội bộ | UDP trực tiếp (`50000–50400`) | `[ ]` | |
| 2 | 1 máy PC LAN công ty ↔ 1 laptop Wifi nhà riêng | LAN ↔ FTTH | UDP trực tiếp (`50000–50400`) | `[ ]` | |
| 3 | Điện thoại dùng mạng 4G/5G (CGNAT) vào phòng có chờ duyệt | 4G/5G Mobile | UDP hoặc TURN/UDP (`3478`) | `[ ]` | |
| 4 | Máy tính ở mạng khách chặn toàn bộ UDP outbound | Firewall chặn UDP | Fallback sang `7881/tcp` hoặc TURN/TLS `5349/tcp` | `[ ]` | |
| 5 | Họp 5–10 người liên tục 60 phút, có chia sẻ màn hình 1080p | Hỗn hợp LAN + 4G | Adaptive Stream + Simulcast | `[ ]` | Độ trễ audio < 300ms |
| 6 | Load test bằng `infrastructure/scripts/load-test.sh` ở 10 / 30 / 50 người | Server Benchmark | SFU fan-out (10 video pub + 40 sub) | `[ ]` | CPU / RAM / Egress Mbps |
