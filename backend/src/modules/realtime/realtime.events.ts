import type { LoungeState } from './dto/realtime.dto';

/**
 * Domain events the realtime gateway publishes onto the in-process bus
 * so feature modules can react without importing the gateway (avoids
 * circular module deps). Lounge consumes `LOUNGE_SYNC` to drive the
 * Synergy engine off continuous co-watching.
 */
export const LOUNGE_SYNC = 'realtime.lounge.sync' as const;

export interface LoungeSyncEvent {
  readonly duoId: string;
  /** The member who emitted this player-state change. */
  readonly userId: string;
  readonly state: LoungeState;
  readonly positionSeconds: number;
  /** Epoch milliseconds when the sync was received. */
  readonly at: number;
}

/** Published on every Audio Orbit playback heartbeat. */
export const ORBIT_HEARTBEAT = 'realtime.orbit.heartbeat' as const;

export interface OrbitHeartbeatEvent {
  readonly duoId: string;
  readonly userId: string;
  readonly positionMs: number;
  readonly isPlaying: boolean;
  /** Epoch milliseconds when the heartbeat was received. */
  readonly at: number;
}
