import { UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WsException,
} from '@nestjs/websockets';

import { WsAuthGuard } from '../realtime/guards/ws-auth.guard';
import { SparkMessageDto, SparkTypingDto } from './dto/spark.dto';
import { duoRoom } from '../realtime/ws.types';
import type { AuthSocket, WsAck } from '../realtime/ws.types';

/**
 * Spark Chat — transient, in-memory chat within a Duo session.
 *
 * A dedicated gateway on the same Socket.IO namespace as RealtimeGateway:
 * the connection is authenticated and joined to its rooms by
 * RealtimeGateway on connect, so this gateway only owns the `spark:*`
 * relays. Nothing is ever persisted — messages exist only in flight.
 */
@WebSocketGateway({
  cors: { origin: true, credentials: true },
})
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) => {
      const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
      return new WsException(
        messages.length > 0 ? messages : 'Invalid message payload',
      );
    },
  }),
)
export class SparkGateway {
  /**
   * Relay an ephemeral message to the other room member. Requires the
   * sender to already be in the duo room (cheap membership proof — no DB
   * hit per message).
   */
  @UseGuards(WsAuthGuard)
  @SubscribeMessage('spark:message')
  message(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() body: SparkMessageDto,
  ): WsAck {
    const room = this.assertInRoom(client, body.duoId);
    client.to(room).emit('spark:message', {
      from: client.data.user!.id,
      text: body.text,
    });
    return { ok: true, room };
  }

  /** Relay a transient typing indicator to the partner. */
  @UseGuards(WsAuthGuard)
  @SubscribeMessage('spark:typing')
  typing(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() body: SparkTypingDto,
  ): WsAck {
    const room = this.assertInRoom(client, body.duoId);
    client.to(room).emit('spark:typing', {
      from: client.data.user!.id,
      isTyping: body.isTyping,
    });
    return { ok: true, room };
  }

  /** Ensure the socket has joined the duo room before relaying. */
  private assertInRoom(client: AuthSocket, duoId: string): string {
    const room = duoRoom(duoId);
    if (!client.rooms.has(room)) {
      throw new WsException('Join the duo room before sending');
    }
    return room;
  }
}
