import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { PrismaModule } from './modules/prisma/prisma.module.js';
import { RedisThrottlerStorage } from './modules/redis/redis-throttler.storage.js';
import { RoomsModule } from './modules/rooms/rooms.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // apps/api/.env overrides the monorepo root .env
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    // Default limit; sensitive endpoints declare stricter limits with @Throttle.
    // Backed by RedisThrottlerStorage (with automatic in-memory fallback when Redis is offline).
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 120 }],
      storage: new RedisThrottlerStorage(),
    }),
    PrismaModule,
    HealthModule,
    UsersModule,
    AuthModule,
    MediaModule,
    RoomsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
