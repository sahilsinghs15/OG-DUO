import {
  Global,
  Inject,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

import { RedisConfig, buildRedisOptions } from '../config/redis.config';
import { REDIS_CLIENT } from './redis.constants';

/**
 * Global Redis infrastructure module.
 *
 * Instantiates ONE long-lived ioredis connection against the standalone
 * Docker Redis instance (port 63799) and exposes it under REDIS_CLIENT.
 * Marked @Global so any feature module can inject the client without a
 * repeated import. The connection is closed cleanly on shutdown.
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): Redis => {
        const cfg = configService.getOrThrow<RedisConfig>('redis');
        const client = new Redis(buildRedisOptions(cfg));

        const logger = new Logger('RedisModule');
        client.on('connect', () =>
          logger.log(`Redis connected ${cfg.host}:${cfg.port}`),
        );
        client.on('error', (err: Error) =>
          logger.error(`Redis error: ${err.message}`),
        );

        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis) {}

  /** Gracefully drain the connection so no commands are lost on exit. */
  async onApplicationShutdown(): Promise<void> {
    await this.client.quit();
  }
}
