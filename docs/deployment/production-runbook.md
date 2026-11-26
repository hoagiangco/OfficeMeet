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
sudo ufw allow 5349/tcp comment "LiveKit TURN TLS"
sudo ufw allow 50000:50400/udp comment "LiveKit WebRTC UDP media"
sudo ufw enable
```

---

## 2. Chuẩn bị Biến môi trường & Cấu hình LiveKit Tự động

Sử dụng script tự động để sinh `.env.prod` (với khóa bí mật ngẫu nhiên chuẩn крипто) và đồng bộ trực tiếp vào `infrastructure/livekit/livekit.prod.yaml`:

```bash
./infrastructure/scripts/init-prod-config.sh \
  --ip <PUBLIC_STATIC_IP> \
  --meet-domain meet.congty.vn \
  --livekit-domain livekit.congty.vn \
  --turn-domain turn.congty.vn

# Chạy chẩn đoán DNS, tường lửa và cấu hình trước khi khởi chạy
./infrastructure/scripts/preflight-nat-check.sh .env.prod
```

- Xem thêm chi tiết kiến trúc TURN và ma trận nghiệm thu thực địa tại [docs/architecture/spike-livekit.md](../architecture/spike-livekit.md).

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
  - Grafana lắng nghe tại `http://127.0.0.1:3001` (đã tự động nạp sẵn dashboard **OfficeMeet – Giám sát Hệ thống & Phòng họp**).
- **Chạy Load Test WebRTC SFU (đơn lẻ hoặc tự động cả 3 mốc 10 / 30 / 50 người kèm báo cáo Markdown)**:
  ```bash
  LIVEKIT_URL=wss://livekit.congty.vn \
  LIVEKIT_API_KEY=<key> \
  LIVEKIT_API_SECRET=<secret> \
  ./infrastructure/scripts/run-benchmark-suite.sh
  ```

---

## 5. Sao lưu, Khôi phục & Diễn tập Restore Cơ sở dữ liệu

- **Sao lưu tự động** (nén `.sql.gz`, giữ 14 ngày gần nhất):
  ```bash
  ./infrastructure/scripts/backup-db.sh
  ```
- **Diễn tập Sao lưu & Khôi phục không ảnh hưởng dữ liệu thật** (tạo DB tạm `officemeet_restore_drill`, khôi phục, kiểm tra đủ 7 bảng cốt lõi rồi tự dọn sạch):
  ```bash
  ./infrastructure/scripts/drill-backup-restore.sh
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
