import { Module } from '@nestjs/common';

import { HealthController } from './health.controller';

/**
 * Health scope — exposes `GET /health`. DataSource (TypeORM core) and the
 * Redis client (global RedisModule) are both globally available, so no
 * imports are needed.
 */
@Module({
  controllers: [HealthController],
})
export class HealthModule {}
