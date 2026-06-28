import type { LoungeState } from '../realtime/dto/realtime.dto';

/** A live co-watching session for a Duo, held ephemerally in Redis. */
export interface LoungeSession {
  readonly duoId: string;
  /** The YouTube video id being co-watched (11 chars), or null if unset. */
  readonly videoId: string | null;
  /** Last known player state (`idle` before the first sync). */
  readonly state: LoungeState | 'idle';
  /** Last known playhead position, in seconds. */
  readonly positionSeconds: number;
  /** Accumulated continuous watch time, in seconds. */
  readonly watchSeconds: number;
  /** How many synergy milestones have already been awarded this session. */
  readonly milestonesAwarded: number;
  /** Epoch ms of the last sync, or null if none yet. */
  readonly lastSyncAt: number | null;
}
