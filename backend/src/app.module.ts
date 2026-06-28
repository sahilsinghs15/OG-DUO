import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';

import {
  databaseConfig,
  DatabaseConfig,
  buildTypeOrmOptions,
} from './config/database.config';
import { redisConfig } from './config/redis.config';
import { authConfig } from './config/auth.config';
import { RedisModule } from './redis/redis.module';

// Feature modules (modular monolith — each owns its bounded scope).
import { AuthModule } from './modules/auth/auth.module';
import { UserModule } from './modules/user/user.module';
import { DuoModule } from './modules/duo/duo.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { LoungeModule } from './modules/lounge/lounge.module';
import { LeaderboardModule } from './modules/leaderboard/leaderboard.module';
import { BeaconsModule } from './modules/beacons/beacons.module';
import { AudioOrbitModule } from './modules/audio-orbit/audio-orbit.module';
import { SparkModule } from './modules/spark/spark.module';
import { HealthModule } from './modules/health/health.module';

/**
 * Root container module.
 *
 *  - ConfigModule is global, loading typed namespaced registries.
 *  - TypeOrmModule is wired asynchronously off the database registry
 *    so connection options are derived from validated config, never
 *    hardcoded. `synchronize: false` is enforced in buildTypeOrmOptions.
 *  - EventEmitterModule provides the in-process event bus backing the
 *    event-driven domain (Synergy decay, Beacon caps, Lounge sync).
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env.development', '.env'],
      load: [databaseConfig, redisConfig, authConfig],
    }),

    EventEmitterModule.forRoot({
      wildcard: true,
      delimiter: '.',
      maxListeners: 20,
      verboseMemoryLeak: true,
    }),

    // Cron scheduling (drives the 5:00 AM IST leaderboard flush).
    ScheduleModule.forRoot(),

    // Global rate limiting — 100 requests / 60s per IP per route.
    // NOTE: in-memory storage (per instance). For horizontal scaling,
    // swap in a Redis-backed ThrottlerStorage so the limit is shared.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService): TypeOrmModuleOptions => {
        const cfg = configService.getOrThrow<DatabaseConfig>('database');
        return buildTypeOrmOptions(cfg);
      },
    }),

    // Global shared infrastructure — provides the singleton Redis client.
    RedisModule,

    AuthModule,
    UserModule,
    DuoModule,
    RealtimeModule,
    LoungeModule,
    LeaderboardModule,
    BeaconsModule,
    AudioOrbitModule,
    SparkModule,
    HealthModule,
  ],
  providers: [
    // Global rate-limit guard. Coexists with the global JWT guard
    // (registered in AuthModule); both run on every request.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
