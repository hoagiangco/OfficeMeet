# OfficeMeet – Tài liệu nghiên cứu và định hướng kiến trúc

**Phiên bản:** 0.1  
**Ngày cập nhật:** 26/11/2026  
**Trạng thái:** Đang nghiên cứu kiến trúc và nghiệp vụ  
**Định hướng:** Self-hosted Video Conferencing Platform

---

## 1. Tổng quan dự án

OfficeMeet là ứng dụng họp trực tuyến riêng, được xây dựng để chủ động quản lý hệ thống, dữ liệu, hạ tầng và chi phí vận hành.

Mục tiêu là phát triển một nền tảng họp trực tuyến có khả năng thay thế các nhu cầu họp cơ bản của Zoom, Google Meet hoặc Microsoft Teams, nhưng không phụ thuộc vào dịch vụ cloud/API trả phí của nhà cung cấp bên ngoài.

### 1.1. Yêu cầu đã xác định

| Tiêu chí | Yêu cầu |
|---|---|
| Loại ứng dụng | Audio + Video Conference |
| Số người tối đa | 50 người/phòng |
| Quy mô sử dụng thường xuyên | Khoảng 5–10 người |
| Phạm vi | Public – người ngoài có thể tham gia |
| Thiết bị | PC và điện thoại |
| Truy cập | Trình duyệt, responsive/PWA |
| Máy chủ | Tự quản lý (Self-hosted) |
| Dữ liệu | Tự quản lý |
| Media | Tự vận hành media server |
| Mục tiêu | Nhanh, ổn định, dễ bảo trì, có khả năng mở rộng |

50 người là giới hạn mục tiêu cần kiểm thử, không phải mức năng lực đã được xác nhận của bất kỳ cấu hình máy chủ nào.

---

## 2. Nguyên tắc kiến trúc

### 2.1. Không phụ thuộc dịch vụ SaaS của bên thứ ba

Không sử dụng các dịch vụ cloud làm thành phần bắt buộc để vận hành hệ thống:

- Zoom Video SDK.
- Agora Cloud.
- Twilio Video.
- Daily Cloud.
- LiveKit Cloud.
- Dịch vụ TURN bên ngoài.
- Firebase làm nền tảng bắt buộc.

### 2.2. Có thể sử dụng SDK và mã nguồn mở

Cho phép sử dụng SDK, thư viện và phần mềm mã nguồn mở để rút ngắn thời gian phát triển.

Điều kiện:

1. Có thể tự triển khai trên máy chủ của mình.
2. Không yêu cầu tài khoản cloud của nhà cung cấp để vận hành.
3. Không có giới hạn sử dụng bắt buộc từ dịch vụ SaaS.
4. License cho phép mục đích sử dụng dự kiến.
5. Có thể lưu trữ source code và phiên bản triển khai.
6. Có khả năng thay thế hoặc fork khi cần.
7. Không để nghiệp vụ chính phụ thuộc trực tiếp vào API riêng của một nhà cung cấp.

### 2.3. Kiểm soát phụ thuộc công nghệ

Cần phân biệt:

- **Dependency:** thư viện hoặc phần mềm được sử dụng.
- **Service dependency:** dịch vụ bên ngoài bắt buộc để hệ thống hoạt động.
- **Vendor lock-in:** kiến trúc khiến việc thay thế nhà cung cấp trở nên khó khăn.
- **Operational dependency:** phụ thuộc vào bên khác để vận hành, cập nhật hoặc khôi phục hệ thống.

Mục tiêu là giảm service dependency và vendor lock-in, không nhất thiết phải tự viết lại tất cả phần mềm.

---

## 3. Kiến trúc công nghệ đề xuất

### 3.1. Technology stack

| Thành phần | Công nghệ đề xuất | Vai trò |
|---|---|---|
| Frontend | Next.js + TypeScript | Giao diện ứng dụng |
| Backend | NestJS + Node.js | API và nghiệp vụ |
| Database | PostgreSQL | Lưu dữ liệu |
| ORM | Prisma | Truy vấn database |
| Media Server | LiveKit Self-hosted | Xử lý audio/video |
| Media SDK | LiveKit Client SDK | Kết nối WebRTC |
| Network traversal | TURN tự host | Hỗ trợ kết nối qua NAT/firewall |
| Realtime nghiệp vụ | WebSocket | Chat, thông báo, trạng thái |
| Deployment | Ubuntu + Docker | Vận hành |
| Reverse Proxy | Nginx hoặc Caddy | HTTPS và định tuyến |
| Monitoring | Prometheus + Grafana | Theo dõi hệ thống |

### 3.2. Media server: LiveKit

**Lựa chọn hiện tại: LiveKit Self-hosted.**

Lý do:

- Có sẵn SFU và các chức năng WebRTC phức tạp.
- Có SDK dành cho client.
- Tự triển khai được trên hạ tầng riêng.
- Giảm đáng kể khối lượng tự phát triển media server.
- Phù hợp với mục tiêu triển khai nhanh và có thể kiểm thử mở rộng.

License cần kiểm tra tại phiên bản thực tế trước khi phát hành. LiveKit Server sử dụng Apache 2.0 ở các phiên bản được công bố theo license này.

**Điểm cần lưu ý:**

Dùng LiveKit Self-hosted vẫn phụ thuộc vào dự án mã nguồn mở LiveKit ở mức phát triển, bảo trì và tương thích SDK. Đây không phải là phụ thuộc vào LiveKit Cloud.

### 3.3. So sánh LiveKit và mediasoup

| Tiêu chí | LiveKit | mediasoup |
|---|---|---|
| Kiểu giải pháp | Media server hoàn chỉnh | SFU framework |
| Self-host | Có | Có |
| License | Apache 2.0 | ISC |
| Tích hợp Node.js | Có | Có |
| Mức độ tự xây dựng | Thấp hơn | Cao hơn |
| Tốc độ phát triển MVP | Nhanh hơn | Chậm hơn |
| Kiểm soát sâu | Theo API và kiến trúc LiveKit | Linh hoạt hơn |
| Phù hợp giai đoạn đầu | Rất phù hợp | Có thể nghiên cứu sau |

**Kết luận hiện tại:** Chọn LiveKit cho MVP. Chưa có lý do đủ mạnh để tự xây dựng SFU hoặc chọn mediasoup ngay từ đầu.

---

## 4. Sơ đồ kiến trúc tổng thể

```text
                    CLIENT APPLICATIONS
              +-----------------------------+
              |                             |
              |  PC Browser                 |
              |  Mobile Browser / PWA       |
              |  Future Native Mobile App   |
              |                             |
              +--------------+--------------+
                             |
                 HTTPS / WebSocket / WebRTC
                             |
          +------------------+------------------+
          |                                     |
          v                                     v
+------------------------+        +------------------------+
|    NestJS Backend      |        |   LiveKit SFU Server   |
|                        |        |                        |
| Authentication         |        | Audio Processing       |
| Room Management        |        | Video Processing       |
| Participant Control    |        | Screen Sharing         |
| Invitation             |        | Media Routing          |
| Permissions            |        | Participant Sessions   |
| Audit Log              |        |                        |
+-----------+------------+        +------------------------+
            |                                 |
            v                                 v
+------------------------+        +------------------------+
|      PostgreSQL        |        |     TURN Server        |
|                        |        |                        |
| Users                  |        | NAT Traversal          |
| Rooms                  |        | Relay Connectivity     |
| Meetings               |        |                        |
| Participants           |        +------------------------+
| Invitations            |
| Audit Events           |
+------------------------+
```

### 4.1. Phân chia trách nhiệm

**Next.js**

- Giao diện đăng nhập.
- Dashboard.
- Tạo và quản lý phòng.
- Giao diện họp.
- Danh sách người tham gia.
- Điều khiển microphone, camera.
- Chia sẻ màn hình.
- Chat và thông báo.

**NestJS**

- Authentication.
- Authorization.
- Room lifecycle.
- Quản lý host và participant.
- Waiting room.
- Invitation.
- Tạo media token.
- Kiểm tra giới hạn người tham gia.
- Audit log.
- Nhận và xử lý sự kiện từ media server.

**LiveKit**

- WebRTC.
- Nhận và phân phối audio/video.
- Quản lý media tracks.
- Simulcast.
- Adaptive streaming.
- Media reconnection.

**PostgreSQL**

- Lưu dữ liệu nghiệp vụ.
- Lưu lịch sử cuộc họp.
- Lưu người tham gia.
- Lưu lời mời.
- Lưu audit log.

Không lưu video/audio trực tiếp trong PostgreSQL.

---

## 5. Nguyên tắc chống Vendor Lock-in

Không để nghiệp vụ OfficeMeet gọi trực tiếp SDK LiveKit ở mọi nơi.

Tạo một lớp abstraction:

```text
apps/
  api/
    src/
      modules/
        media/
          interfaces/
            media-provider.interface.ts

          providers/
            livekit/
              livekit.provider.ts

          services/
            media.service.ts
```

Ví dụ interface:

```typescript
interface MediaProvider {
  createRoom(roomId: string): Promise<void>;

  createJoinToken(input: {
    roomId: string;
    identity: string;
    role: string;
  }): Promise<string>;

  removeParticipant(
    roomId: string,
    identity: string
  ): Promise<void>;

  endRoom(roomId: string): Promise<void>;
}
```

Trong tương lai có thể triển khai:

```text
MediaProvider
    |
    +-- LiveKitProvider
    |
    +-- MediasoupProvider
    |
    +-- CustomProvider
```

Lưu ý: abstraction chỉ giúp thay thế phần tích hợp nghiệp vụ. Những tính năng đặc thù của từng media server vẫn cần được chuyển đổi và kiểm thử.

---

## 6. Luồng xử lý nghiệp vụ

### 6.1. Tạo phòng họp

```text
User
  |
  v
Next.js
  |
  v
NestJS API
  |
  +--> Authentication
  |
  +--> Validate permission
  |
  +--> Create room in PostgreSQL
  |
  +--> Generate invitation link
  |
  v
Return room information
```

Phòng trong database không nhất thiết phải tạo ngay trên LiveKit. Media room có thể được tạo khi participant đầu tiên kết nối.

### 6.2. Tham gia phòng

```text
Guest opens invitation link
          |
          v
Next.js meeting page
          |
          v
Request join from NestJS
          |
          v
Validate room
          |
          +--> Room exists?
          |
          +--> Room active?
          |
          +--> Password valid?
          |
          +--> Capacity available?
          |
          +--> Waiting room enabled?
          |
          v
Authorize participant
          |
          v
Generate LiveKit token
          |
          v
Client connects to LiveKit
          |
          v
Publish microphone / camera
          |
          v
Subscribe to other participants
```

**Nguyên tắc bảo mật:**

- LiveKit API Secret chỉ nằm ở backend.
- Client không được tự tạo token.
- Token phải giới hạn room và quyền.
- Không cho participant có quyền host nếu không được cấp phép.

### 6.3. Truyền audio/video

LiveKit sử dụng mô hình SFU (Selective Forwarding Unit).

```text
Participant A
    |
    | Audio + Video
    v
 LiveKit SFU
    |
    +----------> Participant B
    |
    +----------> Participant C
    |
    +----------> Participant D
```

SFU nhận media stream và chuyển tiếp đến những người tham gia có quyền subscribe.

Không sử dụng mô hình P2P full mesh cho phòng đông người vì số kết nối tăng nhanh theo số participant.

### 6.4. Rời phòng

```text
Participant clicks Leave
          |
          v
Client disconnects
          |
          v
LiveKit event
          |
          v
NestJS processes event
          |
          v
Update participant status
          |
          v
Write audit event
```

Cần xử lý trường hợp mất mạng đột ngột. Không nên đánh dấu participant đã rời phòng ngay khi mất một kết nối ngắn hạn.

Cần có disconnect grace period và cơ chế đối chiếu trạng thái thực tế.

### 6.5. Host kết thúc phòng

```text
Host requests End Meeting
          |
          v
Backend checks Host permission
          |
          v
Mark meeting as ended
          |
          v
Disconnect participants
          |
          v
Reject new participants
          |
          v
Write audit log
```

---

## 7. Nghiệp vụ phòng họp cần thiết kế

### 7.1. Vai trò

| Role | Quyền |
|---|---|
| Owner | Chủ sở hữu phòng |
| Host | Điều hành cuộc họp |
| Moderator | Hỗ trợ quản lý participant |
| Participant | Tham gia và sử dụng tính năng được cấp |
| Guest | Người tham gia qua link |

### 7.2. Các chức năng phòng

- Tạo phòng.
- Đặt tên phòng.
- Public/private.
- Password.
- Waiting room.
- Giới hạn participant.
- Link mời.
- Khóa phòng.
- Kết thúc phòng.
- Xóa hoặc lưu lịch sử phòng.

### 7.3. Các vấn đề cần quyết định

**Vòng đời phòng:**

- A: Host phải vào trước, khách mới được tham gia.
- B: Khách có thể vào waiting room, Host vào sau và duyệt.
- C: Người có link có thể tham gia bất kể Host có mặt hay không.

Đề xuất: B.

**Giao diện họp:**

- Gallery View.
- Speaker View.
- Active Speaker.
- Giới hạn số video tile hiển thị đồng thời.

Đề xuất: kết hợp Gallery và Speaker View, mặc định không tải tất cả video của 50 người cùng lúc.

**Host mất kết nối:**

Cần quyết định:

- Chuyển host tự động.
- Chờ host reconnect.
- Chỉ định co-host.
- Kết thúc phòng khi host không trở lại.

---

## 8. Hiệu năng và tài nguyên máy chủ

### 8.1. Mục tiêu

| Quy mô | Mục đích |
|---|---|
| 2 người | Kiểm thử cơ bản |
| 5 người | Kiểm thử thường xuyên |
| 10 người | Mức sử dụng dự kiến |
| 30 người | Kiểm thử tải trung bình |
| 50 người | Mục tiêu tối đa |

### 8.2. Băng thông minh họa

Giả sử mỗi participant gửi video 1 Mbps:

- 10 người gửi: khoảng 10 Mbps ingress.
- Mỗi người nhận 9 video: khoảng 90 Mbps egress tổng cộng.
- 50 người gửi: khoảng 50 Mbps ingress.
- Nếu mỗi người chỉ nhận 9 video: khoảng 450 Mbps egress.

Đây chỉ là ví dụ để hiểu tải SFU, không phải dự báo chính xác.

Nếu tất cả 50 người nhận video của 49 người còn lại thì băng thông egress có thể lên đến khoảng 2.45 Gbps ở giả định 1 Mbps/stream.

Thực tế phụ thuộc vào:

- Resolution.
- Frame rate.
- Codec.
- Simulcast.
- Số video đang subscribe.
- TURN relay.
- Retransmission.
- Mạng người tham gia.
- Chất lượng kết nối.

### 8.3. Tối ưu

- Chỉ subscribe video cần hiển thị.
- Ưu tiên audio.
- Dùng simulcast.
- Adaptive streaming.
- Giới hạn video tile.
- Active Speaker.
- Điều chỉnh độ phân giải theo mạng.
- Không tải 50 video cùng lúc trên điện thoại.

### 8.4. Cấu hình máy chủ ban đầu

Có thể bắt đầu thử nghiệm bằng một máy chủ riêng cho tất cả thành phần.

Cấu hình tham khảo để benchmark:

| Thành phần | Cấu hình thử nghiệm |
|---|---|
| CPU | 8 vCPU |
| RAM | 16 GB |
| Network | 1 Gbps |
| Disk | SSD/NVMe |
| OS | Ubuntu Server LTS |

Đây không phải cấu hình bảo đảm 50 người. Cần kiểm thử thực tế trước khi xác nhận năng lực.

Khi tải tăng, có thể tách:

- Web/API server.
- Database server.
- Media server.
- TURN server.

---

## 9. Bảo mật và độ tin cậy

### 9.1. Authentication

- Đăng nhập tài khoản.
- Guest join.
- Token expiration.
- Refresh token.
- Quản lý session.

### 9.2. Authorization

- RBAC.
- Phân quyền host/moderator.
- Kiểm soát quyền publish/subscribe.
- Không cho khách tự nâng quyền.

### 9.3. Public room security

- Room password.
- Waiting room.
- Invitation expiration.
- Rate limiting.
- Chống spam join.
- Chống tạo phòng hàng loạt.
- Giới hạn số participant.
- Chặn participant.
- Kiểm soát quyền screen sharing.

### 9.4. Reliability

- Reconnect.
- Network quality monitoring.
- Disconnect grace period.
- Event reconciliation.
- Audit log.
- Backup database.
- Health check.
- Graceful shutdown.
- Rollback khi nâng cấp.

### 9.5. Hạ tầng mạng

WebRTC cần cấu hình mạng riêng phù hợp:

- HTTPS cho web/API.
- UDP ports cho media.
- TURN UDP/TCP/TLS khi cần.
- Public IP hoặc NAT port forwarding.
- Firewall.
- DNS.

Cloudflare Tunnel có thể hỗ trợ web/API trong những trường hợp phù hợp, nhưng không thay thế cấu hình UDP media của WebRTC.

---

## 10. Cấu trúc thư mục đề xuất

Monorepo:

```text
officemeet/
│
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── meetings/
│   │   │   ├── participants/
│   │   │   ├── media/
│   │   │   └── chat/
│   │   ├── hooks/
│   │   └── lib/
│   │
│   └── api/
│       └── src/
│           ├── modules/
│           │   ├── auth/
│           │   ├── users/
│           │   ├── rooms/
│           │   ├── meetings/
│           │   ├── participants/
│           │   ├── invitations/
│           │   ├── media/
│           │   └── audit/
│           ├── common/
│           └── config/
│
├── packages/
│   ├── database/
│   ├── shared-types/
│   ├── validation/
│   └── ui/
│
├── infrastructure/
│   ├── docker/
│   ├── livekit/
│   ├── coturn/
│   ├── nginx/
│   └── monitoring/
│
├── docs/
│   ├── architecture/
│   ├── business/
│   ├── database/
│   ├── api/
│   ├── security/
│   └── deployment/
│
├── AGENTS.md
├── docker-compose.yml
├── package.json
└── README.md
```

---

## 11. Database sơ bộ

Các bảng dự kiến:

| Table | Mục đích |
|---|---|
| users | Tài khoản |
| rooms | Thông tin phòng |
| room_members | Thành viên được cấp quyền |
| room_invites | Link mời |
| meetings | Phiên họp thực tế |
| participants | Người tham gia |
| chat_messages | Tin nhắn |
| meeting_events | Sự kiện cuộc họp |
| user_devices | Thiết bị |

### 11.1. Phân biệt Room và Meeting

- Room: thực thể phòng họp, có thể tồn tại lâu dài.
- Meeting: một phiên họp cụ thể diễn ra trong room.
- Participant: một người tham gia một phiên họp.

Cách phân biệt này giúp lưu được lịch sử nhiều lần họp trong cùng một phòng.

### 11.2. Nguồn dữ liệu trạng thái

PostgreSQL lưu lịch sử và nghiệp vụ.

LiveKit cung cấp trạng thái media participant đang hoạt động.

Không nên biến database thành nơi cập nhật liên tục mọi thay đổi nhỏ của media track.

---

## 12. Lộ trình phát triển

### Phase 1 – Foundation

- Monorepo.
- Next.js.
- NestJS.
- PostgreSQL.
- Prisma.
- Authentication.
- Docker.
- AGENTS.md.
- Coding standards.

### Phase 2 – Media Core

- Cài LiveKit self-hosted.
- Cài TURN.
- Tạo backend token.
- Join room.
- Publish audio/video.
- Subscribe media.
- Disconnect/reconnect.

### Phase 3 – Meeting Business

- Room management.
- Host/Moderator.
- Participant management.
- Waiting room.
- Lock room.
- End meeting.
- Invitation.

### Phase 4 – Meeting Features

- Chat.
- Screen sharing.
- Gallery.
- Speaker view.
- Active speaker.
- Network status.
- Device selection.

### Phase 5 – Reliability

- Reconnection.
- Event reconciliation.
- Rate limiting.
- Security testing.
- Load testing.
- Monitoring.
- Backup/restore.

### Phase 6 – Production

- Production deployment.
- TLS.
- Firewall.
- DNS.
- Database backup.
- Monitoring.
- Update/rollback procedure.

---

## 13. Các vấn đề chưa chốt và cần nghiên cứu tiếp

| STT | Chủ đề | Trạng thái |
|---|---|---|
| 1 | LiveKit Self-hosted deployment | Chưa nghiên cứu chi tiết |
| 2 | License và chính sách sử dụng LiveKit | Cần xác minh theo phiên bản |
| 3 | TURN server và NAT traversal | Chưa chốt |
| 4 | Host lifecycle | Chưa chốt |
| 5 | Waiting room | Đề xuất B |
| 6 | Gallery/Speaker layout | Chưa chốt |
| 7 | Host disconnect và transfer | Chưa chốt |
| 8 | Participant permissions | Cần đặc tả |
| 9 | Database schema chi tiết | Chưa thiết kế |
| 10 | API specification | Chưa thiết kế |
| 11 | Mobile browser compatibility | Cần kiểm thử |
| 12 | Screen sharing trên mobile | Cần nghiên cứu |
| 13 | Load testing 50 participants | Chưa thực hiện |
| 14 | Monitoring và alerting | Chưa thiết kế |
| 15 | Backup và disaster recovery | Chưa thiết kế |
| 16 | Thay thế LiveKit khi cần | Cần thiết kế adapter |

---

## 14. Thứ tự nghiên cứu tiếp theo

Không nên bắt đầu viết toàn bộ ứng dụng ngay.

Thứ tự đề xuất:

1. Nghiên cứu sâu kiến trúc WebRTC và SFU để hiểu cách truyền media.
2. Nghiên cứu LiveKit Server, SDK, license và giới hạn self-hosted.
3. Thiết kế luồng tạo phòng, tham gia, rời phòng, kết thúc phòng.
4. Thiết kế host, moderator, guest và waiting room.
5. Thiết kế database và API.
6. Thiết kế mạng, TURN và triển khai server.
7. Thiết kế giao diện họp.
8. Xây dựng MVP và benchmark.

## 15. Kết luận định hướng

Phương án được chọn hiện tại:

**Next.js + NestJS + PostgreSQL + LiveKit Self-hosted + TURN tự host.**

Các nguyên tắc cốt lõi:

- Tự sở hữu ứng dụng và dữ liệu.
- Tự vận hành hạ tầng.
- Không phụ thuộc dịch vụ cloud video bên ngoài.
- Dùng mã nguồn mở để tăng tốc triển khai.
- Có lớp abstraction cho media server.
- Không tự phát triển SFU trong giai đoạn đầu.
- Kiểm thử thực tế trước khi cam kết 50 người/phòng.
- Ưu tiên ổn định và dễ bảo trì hơn việc chạy theo quá nhiều tính năng.

**Mục tiêu cuối cùng:** Xây dựng một nền tảng họp trực tuyến riêng, có thể tự vận hành lâu dài, kiểm soát chi phí và có khả năng thay đổi công nghệ mà không phải viết lại toàn bộ ứng dụng.
