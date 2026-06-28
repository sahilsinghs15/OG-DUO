import { Module } from '@nestjs/common';

import { DuoModule } from '../duo/duo.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LoungeController } from './lounge.controller';
import { LoungeService } from './lounge.service';

/**
 * YouTube Lounge scope — manages live co-watching sessions and the first
 * Synergy trigger (continuous-watch milestones → `duo.synergy.award`).
 *
 *  - DuoModule  → membership checks via DuoService.
 *  - RealtimeModule → RealtimeGateway for room broadcasts + the source of
 *    the `realtime.lounge.sync` events this module listens to.
 *  - Redis client is global (RedisModule); EventEmitter2 is global too.
 */
@Module({
  imports: [DuoModule, RealtimeModule],
  controllers: [LoungeController],
  providers: [LoungeService],
  exports: [LoungeService],
})
export class LoungeModule {}
