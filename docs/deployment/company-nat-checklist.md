# Checklist hạ tầng mạng cho máy chủ đặt tại công ty (sau NAT / tường lửa)

Máy chủ OfficeMeet đặt trong mạng nội bộ công ty cần cả người dùng **bên ngoài Internet (4G/nhà riêng)** và người dùng **ngay trong mạng LAN công ty** kết nối được WebRTC.

Cần bộ phận IT xác nhận các mục dưới đây trước Giai đoạn 2 (Media Core):

## 1. IP công khai & Tên miền

- [ ] Công ty có **01 địa chỉ IPv4 công khai tĩnh** (Static Public IP).
- [ ] Các bản ghi DNS `A` trỏ về IP công khai tĩnh đó:
  - `meet.<ten-cong-ty>.vn` (giao diện web & API)
  - `livekit.<ten-cong-ty>.vn` (signaling WebSocket)
  - `turn.<ten-cong-ty>.vn` (TURN/TLS dự phòng qua tường lửa)

## 2. Mở cổng và Port Forwarding trên Firewall / Router biên

Chuyển tiếp (NAT port-forward) từ IP công khai vào IP LAN của máy chủ Ubuntu chạy OfficeMeet:

| Cổng | Giao thức | Mục đích | Bắt buộc |
|---|---|---|---|
| `80` | TCP | Cấp/gia hạn chứng chỉ TLS tự động (Let's Encrypt) | Có (hoặc dùng DNS challenge) |
| `443` | TCP | HTTPS (Web, API, LiveKit WSS) | **Bắt buộc** |
| `7881` | TCP | WebRTC qua TCP (khi UDP bị chặn) | **Bắt buộc** |
| `3478` | UDP | STUN / TURN UDP | **Bắt buộc** |
| `5349` | TCP | TURN/TLS qua tường lửa hạn chế UDP | **Bắt buộc** |
| `50000–50400` | UDP | Luồng âm thanh/hình ảnh WebRTC trực tiếp (400 cổng cho ≤50 người) | **Bắt buộc** |

## 3. Truy cập từ bên trong mạng LAN công ty (Split-horizon DNS / NAT Hairpin)

Nếu máy tính trong công ty gọi tới IP công khai của chính công ty mà router biên không hỗ trợ **NAT Loopback / Hairpinning**, kết nối WebRTC sẽ thất bại.

Chọn **một trong hai** phương án:

- [ ] **Phương án khuyến nghị (Split-horizon DNS):** DNS nội bộ của công ty phân giải `meet.` / `livekit.` về IP LAN hoặc router biên có bật NAT Hairpin cho cả TCP lẫn UDP.
- [ ] **Cấu hình LiveKit:** Đặt `rtc.node_ip` là IP công khai tĩnh và `rtc.use_external_ip: false` trong `livekit.yaml` để ICE candidate luôn chứa đúng IP công khai.
