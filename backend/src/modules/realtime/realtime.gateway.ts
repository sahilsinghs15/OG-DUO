import { Logger, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { Server } from 'socket.io';

import { DuoService } from '../duo/duo.service';
import {
  DuoRoomDto,
  LoungeSyncDto,
  OrbitHeartbeatDto,
} from './dto/realtime.dto';
import { WsAuthGuard } from './guards/ws-auth.guard';
import {
  LOUNGE_SYNC,
  LoungeSyncEvent,
  ORBIT_HEARTBEAT,
  OrbitHeartbeatEvent,
} from './realtime.events';
import { duoRoom, userRoom } from './ws.types';
// Type-only: these appear in @SubscribeMessage-decorated signatures.
import type { AuthSocket, WsAck } from './ws.types';
import type { JwtAccessPayload } from '../auth/auth.types';

/**
 * Global realtime backbone (Socket.IO over the Fastify HTTP server).
 *
 * Responsibilities:
 *   - authenticate the WebSocket handshake using our JWT access tokens
 *   - separate traffic into per-Duo rooms (`duo_room_<uuid>`), gated on
 *     verified membership
 *   - relay ephemeral Spark Chat + YouTube Lounge sync between the two
 *     members (nothing is persisted here)
 *   - expose `emitToDuo()` so other modules can push server-originated
 *     events into a room
 *
 * The IoAdapter is wired in main.ts so this works under FastifyAdapter.
 */
@WebSocketGateway({
  cors: { origin: true, credentials: true },
})
// Global pipes don't apply to WS payloads, so bind validation here:
// strict whitelisting + transform for every @MessageBody() DTO. The
// exceptionFactory throws a WsException so failures surface to the
// client as a structured 'exception' event (not a generic 500).
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
    exceptionFactory: (errors) => {
      const messages = errors.flatMap((e) =>
        Object.values(e.constraints ?? {}),
      );
      return new WsException(
        messages.length > 0 ? messages : 'Invalid message payload',
      );
    },
  }),
)
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  private readonly server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly duoService: DuoService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  afterInit(): void {
    this.logger.log('Realtime gateway initialized');
  }

  /**
   * Authenticate on connect: verify the access token from the handshake
   * and pin the principal to `socket.data`. Unauthenticated sockets are
   * disconnected immediately — no message handler ever runs for them.
   */
  async handleConnection(client: AuthSocket): Promise<void> {
    try {
      const token = this.extractToken(client);
      if (!token) {
        throw new Error('missing access token');
      }
      const payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token);
      client.data.user = {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
      };
      // Auto-join the per-user room so the server can push to this user
      // (across devices) — e.g. beacon delivery.
      await client.join(userRoom(payload.sub));
      this.logger.log(`WS connect user=${payload.sub} sid=${client.id}`);
    } catch (error) {
      this.logger.warn(
        `WS handshake rejected sid=${client.id}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      client.emit('error', { message: 'Unauthorized' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthSocket): void {
    this.logger.log(`WS disconnect sid=${client.id}`);
  }

  /**
   * Join a Duo room. Membership is verified through DuoService (which
   * throws if the caller is not one of the two members), so a user can
   * never subscribe to a bond they aren't part of.
   */
  @UseGuards(WsAuthGuard)
  @SubscribeMessage('duo:join')
  async joinDuo(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() body: DuoRoomDto,
  ): Promise<WsAck> {
    const user = client.data.user!;
    try {
      await this.duoService.getDuoSpace(user.id, body.duoId);
    } catch {
      throw new WsException('Not a member of this Duo');
    }
    const room = duoRoom(body.duoId);
    await client.join(room);
    this.logger.log(`user=${user.id} joined ${room}`);
    return { ok: true, room };
  }

  @UseGuards(WsAuthGuard)
  @SubscribeMessage('duo:leave')
  async leaveDuo(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() body: DuoRoomDto,
  ): Promise<WsAck> {
    const room = duoRoom(body.duoId);
    await client.leave(room);
    return { ok: true, room };
  }


  /**
   * YouTube Lounge: relay player state (play/pause/seek/...) to the
   * co-watcher so both iFrame players stay in sync. Zero media is
   * proxied — only the control signal.
   */
  @UseGuards(WsAuthGuard)
  @SubscribeMessage('lounge:sync')
  loungeSync(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() body: LoungeSyncDto,
  ): WsAck {
    const room = this.assertInRoom(client, body.duoId);
    const userId = client.data.user!.id;

    // 1. Relay the control signal to the co-watcher (keeps players synced).
    client.to(room).emit('lounge:sync', {
      from: userId,
      state: body.state,
      positionSeconds: body.positionSeconds,
    });

    // 2. Publish a domain event so the Lounge/Synergy engine can react
    //    without this gateway depending on the Lounge module.
    this.eventEmitter.emit(LOUNGE_SYNC, {
      duoId: body.duoId,
      userId,
      state: body.state,
      positionSeconds: body.positionSeconds,
      at: Date.now(),
    } satisfies LoungeSyncEvent);

    return { ok: true, room };
  }

  /**
   * Audio Orbit: relay lightweight playback coordinate-frame heartbeats
   * (position + play/pause) to the co-listener so both apps stay in
   * sync. Pure relay — room-membership gated, nothing persisted.
   */
  @UseGuards(WsAuthGuard)
  @SubscribeMessage('orbit:heartbeat')
  orbitHeartbeat(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() body: OrbitHeartbeatDto,
  ): WsAck {
    const room = this.assertInRoom(client, body.duoId);
    const userId = client.data.user!.id;

    // Relay the coordinate frame to the co-listener.
    client.to(room).emit('orbit:heartbeat', {
      from: userId,
      positionMs: body.positionMs,
      isPlaying: body.isPlaying,
    });

    // Publish for the Synergy engine (sustained co-listening earns points).
    this.eventEmitter.emit(ORBIT_HEARTBEAT, {
      duoId: body.duoId,
      userId,
      positionMs: body.positionMs,
      isPlaying: body.isPlaying,
      at: Date.now(),
    } satisfies OrbitHeartbeatEvent);

    return { ok: true, room };
  }

  /**
   * Push a server-originated event into a Duo room. Other modules
   * (leaderboard updates, beacons, synergy bumps) call this to fan out.
   */
  emitToDuo(duoId: string, event: string, payload: unknown): void {
    this.server.to(duoRoom(duoId)).emit(event, payload);
  }

  /**
   * Push a server-originated event directly to a single user (all of
   * their connected devices). Used to relay beacons to the partner.
   */
  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server.to(userRoom(userId)).emit(event, payload);
  }

  /** Ensure the socket has joined the duo room before relaying. */
  private assertInRoom(client: AuthSocket, duoId: string): string {
    const room = duoRoom(duoId);
    if (!client.rooms.has(room)) {
      throw new WsException('Join the duo room before sending');
    }
    return room;
  }

  /** Pull the bearer token from handshake auth, header, or query. */
  private extractToken(client: AuthSocket): string | null {
    const auth = client.handshake.auth?.token as unknown;
    if (typeof auth === 'string' && auth.length > 0) {
      return auth.replace(/^Bearer\s+/i, '');
    }
    const header = client.handshake.headers?.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice(7);
    }
    const query = client.handshake.query?.token;
    if (typeof query === 'string' && query.length > 0) {
      return query;
    }
    return null;
  }
}
