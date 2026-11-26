# OfficeMeet

Nền tảng họp trực tuyến âm thanh, hình ảnh và chia sẻ màn hình **tự vận hành (self-hosted)**, không phụ thuộc dịch vụ đám mây bên thứ ba.

- **Tài liệu nghiên cứu gốc:** [docs/architecture/OfficeMeet_Research_Architecture_v0.1.md](docs/architecture/OfficeMeet_Research_Architecture_v0.1.md)
- **Phân tích & kế hoạch triển khai:** [docs/architecture/implementation-plan.md](docs/architecture/implementation-plan.md)
- **Checklist hạ tầng mạng (máy chủ đặt tại công ty sau NAT):** [docs/deployment/company-nat-checklist.md](docs/deployment/company-nat-checklist.md)
- **Quy ước cho lập trình viên & AI agent:** [AGENTS.md](AGENTS.md)

## Kiến trúc & Công nghệ

| Thành phần | Công nghệ | Cổng mặc định (dev) |
|---|---|---|
| Giao diện web / PWA | Next.js 16 + TypeScript + Tailwind v4 (`apps/web`) | `3000` |
| API & nghiệp vụ | NestJS 12 + Zod (`apps/api`) | `4000` (`/api`) |
| Cơ sở dữ liệu | PostgreSQL 17 + Prisma 7 (`packages/database`) | `5433` (`5432` trong Docker) |
| Cache / điều phối | Redis 7 | `6379` |
| Media Server (SFU + TURN) | LiveKit Server self-hosted | `7880` (WS), `7881` (TCP), `7882` (UDP) |

## Khởi chạy môi trường phát triển

Yêu cầu: **Node.js ≥ 22** (kèm `corepack`) và **Docker Desktop**.

```powershell
# 1. Tạo file biến môi trường
Copy-Item .env.example .env

# 2. Cài đặt dependencies
corepack pnpm install

# 3. Khởi động PostgreSQL, Redis, LiveKit bằng Docker
corepack pnpm infra:up

# 4. Tạo bảng cơ sở dữ liệu (Prisma migration)
corepack pnpm db:migrate

# 5. Chạy đồng thời web (http://localhost:3000) và api (http://localhost:4000/api)
corepack pnpm dev
```

## Các lệnh kiểm tra chất lượng

```powershell
corepack pnpm build
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
```
