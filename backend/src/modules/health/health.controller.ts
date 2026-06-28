import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { SkipThrottle } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';

import { REDIS_CLIENT } from '../../redis/redis.constants';
import { Public } from '../auth/decorators/public.decorator';

interface HealthReport {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  redis: 'up' | 'down';
  uptimeSeconds: number;
  timestamp: string;
}

/**
 * Liveness/readiness probe for load balancers and orchestrators.
 *
 * Mounted at `/health` (VERSION_NEUTRAL, so no `/v1` prefix), `@Public()`
 * so the global JWT guard skips it, and `@SkipThrottle()` so frequent
 * probes never trip the rate limiter. Returns 200 when DB + Redis are
 * reachable, else 503 with which dependency is down.
 */
@Controller({ version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  @Public()
  @SkipThrottle()
  @Get('health')
  async check(): Promise<HealthReport> {
    const [db, redis] = await Promise.all([this.pingDb(), this.pingRedis()]);
    const healthy = db && redis;

    const report: HealthReport = {
      status: healthy ? 'ok' : 'degraded',
      db: db ? 'up' : 'down',
      redis: redis ? 'up' : 'down',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    if (!healthy) {
      throw new ServiceUnavailableException(report);
    }
    return report;
  }

  private async pingDb(): Promise<boolean> {
    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private async pingRedis(): Promise<boolean> {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }
}
