import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { DuoModule } from '../duo/duo.module';
import { RealtimeGateway } from './realtime.gateway';
import { WsAuthGuard } from './guards/ws-auth.guard';

/**
 * Realtime infrastructure module.
 *
 *  - AuthModule re-exports JwtModule → the gateway verifies handshake
 *    tokens with the same JwtService the HTTP layer uses.
 *  - DuoModule exports DuoService → room joins are membership-checked.
 *  - The gateway is exported so Lounge / Spark / Beacon modules can
 *    inject it to broadcast into duo rooms.
 */
@Module({
  imports: [AuthModule, DuoModule],
  providers: [RealtimeGateway, WsAuthGuard],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
