import { RedisThrottlerStorage } from './redis-throttler.storage.js';

describe('RedisThrottlerStorage', () => {
  it('tracks hits within TTL, blocks when exceeding limit, and resets after expiration', async () => {
    vi.useFakeTimers();
    const storage = new RedisThrottlerStorage(undefined);

    const first = await storage.increment('ip-1', 60_000, 2, 30_000, 'default');
    expect(first.totalHits).toBe(1);
    expect(first.isBlocked).toBe(false);

    const second = await storage.increment('ip-1', 60_000, 2, 30_000, 'default');
    expect(second.totalHits).toBe(2);
    expect(second.isBlocked).toBe(false);

    const third = await storage.increment('ip-1', 60_000, 2, 30_000, 'default');
    expect(third.totalHits).toBe(3);
    expect(third.isBlocked).toBe(true);
    expect(third.timeToBlockExpire).toBe(30);

    // Advance past TTL and block duration
    vi.advanceTimersByTime(61_000);
    const afterExpiry = await storage.increment('ip-1', 60_000, 2, 30_000, 'default');
    expect(afterExpiry.totalHits).toBe(1);
    expect(afterExpiry.isBlocked).toBe(false);

    storage.onModuleDestroy();
    vi.useRealTimers();
  });
});
