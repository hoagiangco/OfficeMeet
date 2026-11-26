# AGENTS.md – apps/api (NestJS)

Read the root [AGENTS.md](../../AGENTS.md) first.

## NestJS version notes

- This app uses **NestJS 12**, likely newer than your training data. Docs index: https://docs.nestjs.com/llms.txt
- Nest packages and this project are **ESM only**: relative imports end in `.js`, there is no `__dirname` (use `import.meta.dirname`).
- Tests run on **Vitest** (`vi.fn()`, not `jest.fn()`); unit tests are `*.spec.ts` next to the source file.
- Lint: `oxlint --type-aware`.
- Do **not** add `@nestjs/observe`, `nest deploy` / `@nestjs/mau` or any other SaaS telemetry/hosting – the project is fully self-hosted.

## Structure

- `src/main.ts` – bootstrap; global prefix `/api`, helmet, cookie-parser, CORS.
- `src/config/env.ts` – Zod-validated environment. Add every new env var here and to `/.env.example`.
- `src/common/` – cross-cutting pipes, guards, filters.
- `src/modules/<feature>/` – one Nest module per feature (`auth`, `users`, `media`, `health`, `prisma`, …).

## Rules

- Validate request bodies with `ZodValidationPipe` + schemas from `@officemeet/shared`.
- Database access via `PrismaService` only (models defined in `packages/database`).
- Never import `livekit-server-sdk` outside `modules/media/providers/livekit`. Use `MediaService`.
- Protected routes use `@UseGuards(JwtAuthGuard)`; add `@AllowGuest()` only where guests are allowed.
