# OfficeMeet – Phân tích tài liệu & Kế hoạch triển khai

Nguồn: [OfficeMeet_Research_Architecture_v0.1.md](file:///e:/Web%20Project/OfficeMeet/OfficeMeet_Research_Architecture_v0.1.md)
Hiện trạng workspace: chỉ có tài liệu này, **chưa có mã nguồn**.

---

## 0. Quyết định đã chốt (26/11/2026)

| # | Chủ đề | Quyết định |
|---|---|---|
| 1 | Vòng đời phòng | **B** – khách vào phòng chờ, host duyệt; có thể tắt phòng chờ cho từng phòng |
| 2 | Host mất kết nối | Chờ 60–120s → tự chuyển cho co-host/moderator; không có ai thì phòng tiếp tục, khách mới phải chờ |
| 3 | Đăng nhập | Tự xây email + mật khẩu (JWT access + refresh token) |
| 4 | Tạo phòng | Chỉ người có tài khoản; khách chỉ được vào phòng |
| 5 | Chat | **Không làm ở MVP** |
| 6 | Tính năng MVP | Chia sẻ màn hình, PWA, mật khẩu phòng (+ điều khiển host tối thiểu: duyệt phòng chờ, chuyển host, kết thúc họp) |
| 7 | Hạ tầng | **Máy chủ đặt tại công ty, sau NAT/tường lửa** |
| 8 | Ngôn ngữ | Tiếng Việt, dựng sẵn i18n để thêm tiếng Anh |
| 9 | Bắt đầu | **Dựng khung dự án trước** (monorepo, Next.js, NestJS, Prisma, Docker) |

**Ngoài phạm vi MVP**: chat, giơ tay/cảm xúc, khóa phòng, host tắt mic/mời ra, ghi hình, SSO, native app.

> [!WARNING]
> **Máy chủ sau NAT công ty** là rủi ro lớn nhất. Cần phòng IT xác nhận:
> - IP công khai **tĩnh**; tên miền trỏ về IP đó (cần cho HTTPS và TURN/TLS).
> - Port forward: **443/TCP** (web + TURN/TLS), **7881/TCP** (WebRTC TCP), **dải UDP** (vd. 50000–60000) và **3478/UDP** (TURN).
> - Router hỗ trợ **NAT hairpin**, hoặc có DNS nội bộ trỏ tên miền về IP LAN, để người dùng trong công ty kết nối được.
> - LiveKit phải cấu hình `rtc.node_ip` = IP công khai (tắt `use_external_ip` nếu STUN trả sai).
>
> Vì đã chọn dựng khung trước, thử nghiệm mạng sẽ làm ngay sau khung dự án (Phase 2), **trước** phần nghiệp vụ.

---

## 1. Đánh giá tổng quan

| Khía cạnh | Đánh giá |
|---|---|
| Định hướng kiến trúc | ✅ Hợp lý. Next.js + NestJS + PostgreSQL + LiveKit self-hosted là stack đã được kiểm chứng cho quy mô 5–50 người/phòng. |
| Quyết định "không tự viết SFU" | ✅ Đúng. Tiết kiệm hàng tháng công sức, rủi ro thấp. |
| Lớp abstraction `MediaProvider` | ✅ Tốt, nhưng nên giữ **mỏng** (chỉ ở backend). Frontend vẫn dùng LiveKit Client SDK trực tiếp – cần cô lập trong `features/media`. |
| Tách Room / Meeting / Participant | ✅ Thiết kế dữ liệu đúng hướng. |
| Lộ trình | ⚠️ Phase 1 làm Auth trước Media → rủi ro lớn nhất (WebRTC/mạng/TURN) bị kiểm chứng muộn. Nên đưa **PoC media lên sớm nhất**. |
| Độ chi tiết nghiệp vụ | ⚠️ Còn nhiều điểm "chưa chốt" (host lifecycle, quyền, chat, layout). |

---

## 2. Các điểm thiếu / cần điều chỉnh trong tài liệu

### 2.1. Kỹ thuật

1. **LiveKit đã có TURN tích hợp sẵn** (embedded TURN, TURN/TLS trên 443 và TURN/UDP). Với quy mô MVP có thể **không cần coturn riêng** → giảm 1 thành phần vận hành. Chỉ tách coturn khi cần scale hoặc tách máy.
2. **Thiếu Redis.** Cần cho: LiveKit multi-node (sau này), rate limiting, lưu trạng thái waiting room / presence tạm thời, Socket.IO adapter khi scale nhiều instance API.
3. **Kênh realtime nghiệp vụ bị trùng lặp.** Tài liệu đề xuất WebSocket riêng cho chat/thông báo, trong khi LiveKit đã có **Data Channel** và **participant metadata/attributes**. Cần chốt:
   - Trong phòng họp (chat, raise hand, reaction): có thể dùng LiveKit data messages.
   - **Ngoài phòng họp** (waiting room – khách chưa có token LiveKit, thông báo được duyệt/từ chối): **bắt buộc** cần WebSocket (Socket.IO) hoặc SSE từ NestJS.
   - Nếu cần **lưu lịch sử chat** → backend phải nhận/ghi tin nhắn (qua WebSocket NestJS hoặc qua webhook/agent).
4. **Webhook LiveKit** là nguồn sự kiện chính (`participant_joined`, `participant_left`, `room_finished`…) → cần endpoint xác thực chữ ký webhook, xử lý **idempotent**, và job **reconciliation** định kỳ gọi `RoomService.ListParticipants` để đối chiếu.
5. **Token LiveKit**: cần TTL ngắn, `roomJoin` chỉ đúng 1 room, grant `canPublish/canSubscribe/canPublishData/canPublishSources` theo role. Thay đổi quyền runtime dùng `UpdateParticipant` từ backend.
6. **Giới hạn mobile cần ghi rõ**:
   - iOS Safari **không hỗ trợ chia sẻ màn hình** từ trình duyệt; Android Chrome hỗ trợ hạn chế.
   - Tab nền trên mobile có thể bị tạm dừng camera/mic.
   - PWA trên iOS có hạn chế quyền thiết bị → cần kiểm thử sớm.
7. **Thiếu quyết định Recording** (LiveKit Egress) – nên ghi rõ là *ngoài phạm vi MVP*.
8. **Monitoring**: LiveKit xuất metrics Prometheus sẵn – tận dụng, không cần tự viết.

### 2.2. Nghiệp vụ cần chốt trước khi code Phase nghiệp vụ

| # | Vấn đề | Đề xuất của tôi |
|---|---|---|
| 1 | Vòng đời phòng | Phương án **B** (waiting room, host duyệt) như tài liệu; cho phép tắt waiting room cho phòng nội bộ. |
| 2 | Host mất kết nối | Grace period 60–120s → nếu có co-host/moderator thì tự chuyển; nếu không thì phòng tiếp tục, waiting room bị treo cho đến khi host quay lại; tự kết thúc sau N phút trống. |
| 3 | Role | Gộp **Owner** (thuộc Room) và **Host/Moderator/Participant/Guest** (thuộc Meeting). Owner mặc định là Host. |
| 4 | Ai được tạo phòng | Chỉ user có tài khoản. Guest chỉ được join. |
| 5 | Chat | Có lưu lịch sử trong meeting; không có chat ngoài meeting ở MVP. |
| 6 | Layout | Gallery tối đa 9–16 tile (desktop), 4 tile (mobile), có phân trang + Speaker view. |
| 7 | Đăng nhập | Email + password tự xây (JWT access + refresh rotation). OAuth/SSO để sau. |

---

## 3. Kiến trúc triển khai đề xuất (điều chỉnh)

```mermaid
flowchart LR
  C["Browser / PWA"] -->|HTTPS| P["Caddy (TLS, reverse proxy)"]
  P --> W["Next.js (web)"]
  P --> A["NestJS (api + Socket.IO)"]
  P -->|WSS signaling| L["LiveKit Server (+ embedded TURN)"]
  C -->|"UDP media / TURN-TLS 443"| L
  A --> DB[("PostgreSQL")]
  A --> R[("Redis")]
  L --> R
  L -->|Webhooks| A
  M["Prometheus + Grafana"] -.-> A
  M -.-> L
```

**Monorepo**: pnpm workspaces + Turborepo.
**Gói dùng chung**: `packages/database` (Prisma), `packages/shared-types`, `packages/validation` (Zod – dùng cả FE và BE), `packages/ui`.

---

## 4. Kế hoạch triển khai theo giai đoạn

> [!IMPORTANT]
> Thay đổi chính so với tài liệu: thêm **Phase 0 – PoC Media** để kiểm chứng rủi ro lớn nhất (WebRTC, mạng, mobile) trước khi đầu tư vào nghiệp vụ.

> [!NOTE]
> Theo quyết định #9, thứ tự thực hiện: **Phase 1 (khung) → Phase 0 (thử nghiệm media trên máy chủ công ty, gộp vào đầu Phase 2) → Phase 3…** Chat bị loại khỏi Phase 3–4; bảng `chat_messages` chưa tạo.

### Phase 0 – PoC Media & Spike kỹ thuật (≈1 tuần, thực hiện sau Phase 1)
- Chạy LiveKit server bằng Docker local (`--dev`), 1 trang Next.js tối giản + script tạo token.
- Kiểm chứng: 2–5 người join, audio/video, screen share desktop, mobile Android/iOS browser.
- Thử trên 1 VPS có public IP: UDP ports, TURN/TLS 443, mạng 4G, mạng công ty có firewall.
- Xác minh license LiveKit server + SDK ở phiên bản sẽ dùng, pin version.
- **Đầu ra**: báo cáo spike (`docs/architecture/spike-livekit.md`), quyết định coturn có cần hay không.

### Phase 1 – Foundation (≈1–1,5 tuần)
- Monorepo pnpm + Turborepo, ESLint/Prettier, TypeScript strict, Husky + commitlint.
- `apps/web` (Next.js App Router, Tailwind, shadcn/ui), `apps/api` (NestJS, config validation, Swagger, Pino logger).
- `packages/database` Prisma + migration đầu tiên (`users`).
- `docker-compose.yml` dev: Postgres, Redis, LiveKit.
- Auth: đăng ký/đăng nhập, JWT access + refresh rotation (httpOnly cookie), guest session token.
- CI (GitHub Actions hoặc Gitea/GitLab self-host): lint, typecheck, test, build.
- `AGENTS.md`, coding standards, ADR (Architecture Decision Records) trong `docs/architecture/adr/`.

### Phase 2 – Media Core (≈1,5 tuần)
- Module `media`: `MediaProvider` interface + `LiveKitProvider` (token, remove participant, end room, update permissions).
- Endpoint `POST /rooms/:id/join` → kiểm tra → trả token.
- Webhook receiver LiveKit (verify signature, idempotent bằng event id).
- FE `features/media`: kết nối, publish/subscribe, chọn thiết bị, bật/tắt mic/cam, reconnect UI.
- Disconnect grace period + job reconciliation.

### Phase 3 – Meeting Business (≈2 tuần)
- Schema: `rooms`, `room_members`, `room_invites`, `meetings`, `participants`, `meeting_events`.
- Room CRUD, password (argon2), public/private, giới hạn participant.
- Invite link có hạn dùng/số lượt.
- **Waiting room**: Socket.IO namespace cho khách đang chờ; host duyệt/từ chối → backend cấp token.
- Role & permission (RBAC) + guard NestJS; host actions MVP: duyệt/từ chối phòng chờ, cấp/thu hồi quyền share màn hình, chuyển host (thủ công + tự động sau grace period), kết thúc meeting.
- Audit log.

### Phase 4 – Meeting Features & UI (≈2 tuần)
- Giao diện phòng họp responsive: Gallery (phân trang) + Speaker view + active speaker.
- Chỉ subscribe track đang hiển thị (adaptive stream, dynacast, simulcast).
- Chia sẻ màn hình (desktop; Android hạn chế; iOS không hỗ trợ), danh sách participant, chỉ báo chất lượng mạng.
- Màn hình pre-join (preview cam/mic, chọn thiết bị).
- PWA manifest + service worker cơ bản.

### Phase 5 – Reliability & Testing (≈1,5 tuần)
- Rate limiting (Redis), chống spam join/tạo phòng.
- Test: unit (Jest/Vitest), e2e API (Supertest), e2e UI (Playwright với fake media).
- **Load test**: LiveKit CLI `lk load-test` ở 10 / 30 / 50 người trên cấu hình 8 vCPU / 16 GB, ghi CPU, RAM, băng thông.
- Prometheus + Grafana (metrics LiveKit, API, Postgres), alerting cơ bản.
- Backup/restore Postgres (pg_dump định kỳ + diễn tập restore).

### Phase 6 – Production (≈1 tuần)
- Ubuntu LTS + Docker Compose production, Caddy auto TLS, DNS (`meet.`, `api.`, `livekit.`, `turn.`).
- Firewall: 443/TCP, 7881/TCP, UDP range của LiveKit, TURN ports.
- Quy trình deploy/rollback (image tag theo version), health check, graceful shutdown.
- Tài liệu vận hành trong `docs/deployment/`.

**Tổng ước lượng**: ≈ 10–11 tuần cho 1 lập trình viên full-stack (có thể rút ngắn khi làm song song FE/BE).

---

## 5. Tiêu chí chấp nhận MVP

- 10 người họp ổn định 60 phút, độ trễ audio < 300 ms trong mạng nội địa.
- Join thành công qua 4G và mạng có firewall (qua TURN/TLS 443).
- Hoạt động trên Chrome/Edge/Firefox/Safari desktop, Chrome Android, Safari iOS (trừ screen share iOS).
- Load test 50 người có báo cáo số liệu thực tế (đạt hoặc chỉ ra cấu hình cần thiết).
- Không lộ API secret; khách không thể tự nâng quyền (có test).

---

## 6. Rủi ro chính

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Mạng/NAT/firewall làm user không join được | Cao | Phase 0 test thực tế; bật TURN/TLS 443 |
| Mobile browser hạn chế (iOS) | Trung bình | Test sớm ở Phase 0; ghi rõ giới hạn |
| Băng thông egress khi 50 người | Trung bình | Giới hạn tile, simulcast, adaptive stream; benchmark |
| Trạng thái DB lệch với LiveKit | Trung bình | Webhook idempotent + reconciliation job |
| Phạm vi tính năng phình to | Trung bình | Chốt danh sách MVP, ghi rõ ngoài phạm vi (recording, native app, SSO) |
