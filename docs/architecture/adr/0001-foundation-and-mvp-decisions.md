# ADR-0001: Công nghệ nền tảng và phạm vi MVP

- **Ngày:** 26/11/2026
- **Trạng thái:** Đã duyệt

## Bối cảnh

OfficeMeet cần phục vụ họp trực tuyến 5–10 người thường xuyên (tối đa 50 người/phòng), truy cập từ trình duyệt PC và điện thoại, toàn bộ máy chủ đặt tại công ty (sau NAT/tường lửa), không phụ thuộc dịch vụ đám mây trả phí bên ngoài.

## Quyết định

1. **Monorepo:** `pnpm` workspaces + Turborepo.
2. **Ứng dụng:** Next.js (App Router, PWA) + NestJS + PostgreSQL (Prisma) + Redis.
3. **Media Server:** LiveKit Server tự host (Apache 2.0) kèm TURN tích hợp sẵn; bọc sau interface `MediaProvider` ở backend để tránh phụ thuộc cứng.
4. **Xác thực:** Tự xây dựng đăng nhập email + mật khẩu (Argon2id), JWT access token ngắn hạn + refresh token lưu trong `httpOnly` cookie có xoay vòng (rotation) và phát hiện tái sử dụng theo `familyId`. Khách tham gia qua link mời dùng guest token riêng.
5. **Nghiệp vụ MVP:**
   - Chỉ tài khoản đã đăng ký được tạo phòng; khách chỉ tham gia.
   - Phòng chờ theo phương án B (khách vào phòng chờ, host duyệt; có thể tắt theo từng phòng).
   - Host mất kết nối: chờ 60–120 giây rồi tự chuyển quyền cho co-host/moderator; nếu không có thì cuộc họp tiếp tục và phòng chờ tạm giữ.
   - Có mật khẩu phòng, chia sẻ màn hình, PWA.
   - Chưa làm trong MVP: chat, giơ tay/cảm xúc, khóa phòng, host tắt mic/mời ra, ghi hình.
6. **Ngôn ngữ giao diện:** Mặc định tiếng Việt (`vi`), tách sẵn từ điển `en`.
