import { Module } from '@nestjs/common';

import { DuoModule } from '../duo/duo.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { AudioOrbitController } from './audio-orbit.controller';
import { AudioOrbitService } from './audio-orbit.service';

/**
 * Audio Orbit scope — cross-platform (Spotify/Apple) co-listening.
 *
 *  - DuoModule → membership checks.
 *  - RealtimeModule → broadcast resolved tracks to the duo room
 *    (`orbit:track`); live `orbit:heartbeat` relays live in the gateway.
 *  - Redis (global) caches Odesli resolutions + holds the session.
 */
@Module({
  imports: [DuoModule, RealtimeModule],
  controllers: [AudioOrbitController],
  providers: [AudioOrbitService],
  exports: [AudioOrbitService],
})
export class AudioOrbitModule {}
