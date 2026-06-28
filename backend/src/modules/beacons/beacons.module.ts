import { Module } from '@nestjs/common';

import { DuoModule } from '../duo/duo.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { BeaconsController } from './beacons.controller';
import { BeaconsService } from './beacons.service';

/**
 * Duo Beacons scope — interaction-gated daily pings (max 5/day/partner).
 *
 * No DB entity: the daily quota is tracked entirely in Redis (one
 * counter per sender→partner, TTL to 5 AM IST) to keep the footprint at
 * ~zero. Depends on DuoService (bond lookup) + RealtimeGateway (push).
 */
@Module({
  imports: [DuoModule, RealtimeModule],
  controllers: [BeaconsController],
  providers: [BeaconsService],
  exports: [BeaconsService],
})
export class BeaconsModule {}
