# Hướng dẫn Triển khai Production, Giám sát & Khôi phục (Phase 5–6)

Tài liệu này hướng dẫn vận hành hệ thống OfficeMeet trên máy chủ **Ubuntu Server LTS** đặt tại công ty (sau NAT/tường lửa).

- Trước khi triển khai, đảm bảo bộ phận IT đã hoàn tất [Checklist hạ tầng mạng sau NAT](company-nat-checklist.md).

---

## 1. Cấu hình Tường lửa trên Ubuntu (`ufw`)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp comment "SSH"
sudo ufw allow 80/tcp comment "HTTP Let's Encrypt"
sudo ufw allow 443/tcp comment "HTTPS Web/API/WSS/TURN-TLS"
sudo ufw allow 443/udp comment "HTTP/3 QUIC"
sudo ufw allow 7881/tcp comment "LiveKit WebRTC TCP fallback"
sudo ufw allow 3478/udp comment "LiveKit TURN UDP"
sudo ufw allow 50000:60000/udp comment "LiveKit WebRTC UDP media"
sudo ufw enable
```

---

## 2. Chuẩn bị Biến môi trường & Cấu hình LiveKit

1. Tạo file `.env.prod` từ `.env.example` và điền các giá trị bí mật ngẫu nhiên (tối thiểu 32 ký tự cho `JWT_ACCESS_SECRET` và `LIVEKIT_API_SECRET`):
   ```bash
   MEET_DOMAIN=meet.congty.vn
   LIVEKIT_DOMAIN=livekit.congty.vn
   IMAGE_TAG=v0.1.0
   ```
2. Cập nhật `infrastructure/livekit/livekit.prod.yaml`:
   - Thay `<PUBLIC_STATIC_IP>` bằng IPv4 công khai tĩnh của công ty.
   - Thay `<TURN_DOMAIN>` bằng `turn.congty.vn`.
   - Khớp cặp key/secret với `LIVEKIT_API_KEY` và `LIVEKIT_API_SECRET` trong `.env.prod`.

---

## 3. Khởi chạy & Áp dụng Migration

```bash
# Build và khởi động toàn bộ dịch vụ
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build

# Chạy Prisma migration trên database production
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api \
  npx prisma migrate deploy --schema /app/packages/database/prisma/schema.prisma
```

Kiểm tra trạng thái sức khỏe hệ thống:
- `https://meet.congty.vn/api/health` → trả về `{"status":"ok","database":"up","media":...}`

---

## 4. Giám sát (Prometheus + Grafana) và Kiểm thử tải (10 / 30 / 50 người)

- **Metrics**:
  - NestJS API xuất metrics tại `/api/health/metrics` (`officemeet_up`, `officemeet_db_up`, `officemeet_active_rooms`, `officemeet_connected_participants`, `officemeet_grace_participants`).
  - LiveKit xuất metrics Prometheus trên cổng nội bộ `6789/metrics`.
  - Grafana lắng nghe tại `http://127.0.0.1:3001` (chỉ truy cập qua SSH tunnel hoặc mạng quản trị nội bộ).
- **Chạy Load Test WebRTC SFU**:
  ```bash
  LIVEKIT_URL=wss://livekit.congty.vn \
  LIVEKIT_API_KEY=<key> \
  LIVEKIT_API_SECRET=<secret> \
  ./infrastructure/scripts/load-test.sh 50
  ```

---

## 5. Sao lưu & Khôi phục Cơ sở dữ liệu

- **Sao lưu tự động** (nén `.sql.gz`, giữ 14 ngày gần nhất):
  ```bash
  ./infrastructure/scripts/backup-db.sh
  ```
- **Khôi phục từ bản sao lưu**:
  ```bash
  ./infrastructure/scripts/restore-db.sh ./backups/postgres/officemeet_<TIMESTAMP>.sql.gz
  ```

---

## 6. Quy trình Nâng cấp & Rollback không gián đoạn lâu

1. Trước khi nâng cấp, chạy `./infrastructure/scripts/backup-db.sh`.
2. Build image mới gắn thẻ phiên bản (`IMAGE_TAG=v0.1.1`):
   ```bash
   IMAGE_TAG=v0.1.1 docker compose -f docker-compose.prod.yml --env-file .env.prod build
   IMAGE_TAG=v0.1.1 docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
   ```
3. **Rollback về phiên bản trước** nếu phát hiện lỗi sau khi nâng cấp:
   ```bash
   IMAGE_TAG=v0.1.0 docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --no-build
   ```
