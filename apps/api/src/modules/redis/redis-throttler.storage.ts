import { Socket } from 'node:net';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface.js';

interface MemoryBucket {
  hits: number;
  expiresAt: number;
  blockedUntil: number;
}

/**
 * Distributed rate-limit storage backed by Redis (via lightweight RESP2 socket)
 * with automatic fallback to in-memory buckets when Redis is unreachable (e.g. unit tests
 * or local single-process development without Docker).
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly memory = new Map<string, MemoryBucket>();
  private readonly redisHost: string | null;
  private readonly redisPort: number;
  private redisAvailable: boolean;

  constructor(redisUrl = process.env.REDIS_URL) {
    if (redisUrl && process.env.NODE_ENV !== 'test') {
      try {
        const parsed = new URL(redisUrl);
        this.redisHost = parsed.hostname || '127.0.0.1';
        this.redisPort = Number(parsed.port || 6379);
        this.redisAvailable = true;
      } catch {
        this.redisHost = null;
        this.redisPort = 6379;
        this.redisAvailable = false;
      }
    } else {
      this.redisHost = null;
      this.redisPort = 6379;
      this.redisAvailable = false;
    }
  }

  onModuleDestroy(): void {
    this.memory.clear();
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const namespacedKey = `officemeet:throttle:${throttlerName}:${key}`;

    if (this.redisAvailable && this.redisHost) {
      const redisResult = await this.incrementInRedis(namespacedKey, ttl, limit, blockDuration);
      if (redisResult) {
        return redisResult;
      }
    }

    return this.incrementInMemory(namespacedKey, ttl, limit, blockDuration);
  }

  incrementInMemory(
    namespacedKey: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): ThrottlerStorageRecord {
    const now = Date.now();
    this.pruneExpired(now);

    let bucket = this.memory.get(namespacedKey);
    if (!bucket || bucket.expiresAt <= now) {
      bucket = {
        hits: 0,
        expiresAt: now + ttlMs,
        blockedUntil: 0,
      };
      this.memory.set(namespacedKey, bucket);
    }

    if (bucket.blockedUntil > now) {
      return {
        totalHits: bucket.hits + 1,
        timeToExpire: Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)),
        isBlocked: true,
        timeToBlockExpire: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)),
      };
    }

    bucket.hits += 1;
    const isBlocked = bucket.hits > limit;
    if (isBlocked && blockDurationMs > 0) {
      bucket.blockedUntil = now + blockDurationMs;
    }

    return {
      totalHits: bucket.hits,
      timeToExpire: Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)),
      isBlocked,
      timeToBlockExpire:
        isBlocked && blockDurationMs > 0 ? Math.max(1, Math.ceil(blockDurationMs / 1000)) : 0,
    };
  }

  private async incrementInRedis(
    namespacedKey: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): Promise<ThrottlerStorageRecord | null> {
    const host = this.redisHost;
    if (!host) return null;

    try {
      const hits = await this.sendRedisIncrWithExpiry(host, this.redisPort, namespacedKey, ttlMs);
      const isBlocked = hits > limit;
      const ttlSeconds = Math.max(1, Math.ceil(ttlMs / 1000));
      const blockSeconds =
        isBlocked && blockDurationMs > 0 ? Math.max(1, Math.ceil(blockDurationMs / 1000)) : 0;
      return {
        totalHits: hits,
        timeToExpire: ttlSeconds,
        isBlocked,
        timeToBlockExpire: blockSeconds,
      };
    } catch {
      this.logger.warn('Redis unreachable for rate-limit storage; falling back to in-memory store');
      this.redisAvailable = false;
      return null;
    }
  }

  private sendRedisIncrWithExpiry(
    host: string,
    port: number,
    key: string,
    ttlMs: number,
  ): Promise<number> {
    return new Promise((resolve, reject) => {
      const socket = new Socket();
      let settled = false;
      let buffer = '';

      const finish = (err?: Error, value?: number) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(value ?? 1);
      };

      socket.setTimeout(250, () => finish(new Error('Redis timeout')));
      socket.once('error', (err) => finish(err));

      socket.connect(port, host, () => {
        const ttlArg = String(Math.max(1, ttlMs));
        const pipeline =
          `*2\r\n$4\r\nINCR\r\n$${Buffer.byteLength(key)}\r\n${key}\r\n` +
          `*4\r\n$7\r\nPEXPIRE\r\n$${Buffer.byteLength(key)}\r\n${key}\r\n$${ttlArg.length}\r\n${ttlArg}\r\n$2\r\nNX\r\n`;
        socket.write(pipeline);
      });

      socket.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split('\r\n');
        if (lines.length >= 3 && lines[0]?.startsWith(':')) {
          const hits = Number.parseInt(lines[0].slice(1), 10);
          if (Number.isFinite(hits)) {
            finish(undefined, hits);
          }
        }
      });
    });
  }

  private pruneExpired(now: number): void {
    if (this.memory.size < 1000) return;
    for (const [k, v] of this.memory.entries()) {
      if (v.expiresAt <= now && v.blockedUntil <= now) {
        this.memory.delete(k);
      }
    }
  }
}
