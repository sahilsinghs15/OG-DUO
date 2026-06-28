import { Socket } from 'socket.io';

import type { AuthenticatedUser } from '../auth/auth.types';

/** Per-connection state we attach after a successful handshake. */
export interface SocketData {
  user?: AuthenticatedUser;
}

/** A Socket whose `data` carries our authenticated principal. */
export type AuthSocket = Socket & { data: SocketData };

/** Standard ack returned to the emitting client for a message. */
export interface WsAck {
  readonly ok: boolean;
  readonly room?: string;
  readonly error?: string;
}

/** Canonical room name for a Duo's realtime channel. */
export const duoRoom = (duoId: string): string => `duo_room_${duoId}`;

/**
 * Per-user room — every authenticated socket auto-joins its owner's
 * room on connect, so the server can push directly to a user (across
 * all their devices) without knowing their socket ids. Used by beacons.
 */
export const userRoom = (userId: string): string => `user_${userId}`;
