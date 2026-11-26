# AGENTS.md – OfficeMeet

OfficeMeet is a **self-hosted video conferencing platform** (target: 5–10 typical participants, up to 50 per room).

## Non-negotiable architectural principles

1. **Zero mandatory third-party SaaS**: never introduce a dependency on a hosted cloud API (LiveKit Cloud, Twilio, Agora, Firebase, hosted auth/telemetry, external TURN, etc.). Everything must run on our own Ubuntu server in Docker.
2. **Isolate the media server**:
   - Backend business logic calls `MediaService` / `MediaProvider` (`apps/api/src/modules/media`), never `livekit-server-sdk` directly.
   - Frontend media logic lives under `apps/web/src/features/media` only.
3. **Single source of validation**: request and form schemas are defined once with Zod in `packages/shared` and consumed by both `apps/web` and `apps/api`.
4. **PostgreSQL stores business history, not live track churn**: live media state comes from LiveKit; the database records rooms, meetings, participant join/leave, and audit events.
5. **MVP scope (decided 26/11/2026)**:
   - Waiting room (option B: host admits guests; toggleable per room).
   - Host disconnect: 60–120 s grace period → auto-transfer to co-host/moderator; if none, meeting continues and waiting room holds.
   - Registered accounts only may create rooms; guests join via invite link.
   - Included in MVP: screen sharing, room password, PWA.
   - **Out of MVP scope**: chat, raise hand/reactions, room lock, host mute/kick, recording (Egress), SSO, native mobile apps.
   - Default UI language: Vietnamese (`vi`), with `en` dictionary alongside in `apps/web/src/i18n`.

## Monorepo layout

- `apps/web` – Next.js 16 (App Router, Tailwind CSS v4). Also read `apps/web/AGENTS.md`.
- `apps/api` – NestJS 12 (ESM, Vitest, oxlint). Also read `apps/api/AGENTS.md`.
- `packages/database` – Prisma 7 schema, migrations, and `@prisma/adapter-pg` client factory.
- `packages/shared` – Shared TypeScript types and Zod schemas.
- `infrastructure/` – Docker configs for LiveKit, reverse proxy, monitoring.
- `docs/` – Architecture research, implementation plan, ADRs, and deployment guides.

## Common commands (run from repo root with `corepack pnpm`)

- `corepack pnpm infra:up` – start PostgreSQL, Redis, LiveKit in Docker.
- `corepack pnpm db:migrate` – apply Prisma migrations.
- `corepack pnpm dev` – run all packages/apps in watch mode via Turborepo.
- `corepack pnpm build` / `typecheck` / `lint` / `test`.
