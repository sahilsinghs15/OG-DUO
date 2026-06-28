import { registerAs } from '@nestjs/config';
import { RedisOptions } from 'ioredis';

/**
 * Redis configuration registry — points at the standalone Docker
 * Redis instance mapped to the custom local port 63799.
 *
 * Used for ephemeral Spark Chat state, Lounge co-watching player
 * sync fan-out (pub/sub), Duo Beacon rate-limit counters, and the
 * hot leaderboard sorted-sets that are flushed at the 5:00 AM IST cron.
 */
export interface RedisConfig {
  readonly host: string;
  readonly port: number;
}

export const redisConfig = registerAs<RedisConfig>('redis', () => ({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: parseInt(process.env.REDIS_PORT ?? '63799', 10),
}));

/**
 * Production-safe ioredis options. `maxRetriesPerRequest: null` keeps
 * blocking commands (BRPOPLPUSH / pub-sub subscribers) alive across
 * brief network blips instead of erroring the WebSocket gateways.
 */
export const buildRedisOptions = (cfg: RedisConfig): RedisOptions => ({
  host: cfg.host,
  port: cfg.port,
  lazyConnect: false,
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  retryStrategy: (attempt: number): number => Math.min(attempt * 200, 2_000),
});
