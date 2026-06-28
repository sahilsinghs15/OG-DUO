import { Module } from '@nestjs/common';

import { WsAuthGuard } from '../realtime/guards/ws-auth.guard';
import { SparkGateway } from './spark.gateway';

/**
 * Spark Chat scope — ephemeral, in-session chat relays.
 *
 * Owns the `spark:*` WebSocket handlers (a gateway sharing the realtime
 * namespace). No persistence, no controller — purely transient relays.
 * WsAuthGuard is a stateless provider used by the gateway's handlers.
 */
@Module({
  providers: [SparkGateway, WsAuthGuard],
})
export class SparkModule {}
