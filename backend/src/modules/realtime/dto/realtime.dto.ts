import { IsBoolean, IsIn, IsNumber, IsUUID, Min } from 'class-validator';

/** Join/leave a Duo's realtime room. */
export class DuoRoomDto {
  @IsUUID('4')
  readonly duoId!: string;
}

/** Allowed YouTube Lounge player states. */
export const LOUNGE_STATES = [
  'play',
  'pause',
  'seek',
  'buffer',
  'ended',
] as const;
export type LoungeState = (typeof LOUNGE_STATES)[number];

/** YouTube Lounge player-state sync relayed to co-watchers. */
export class LoungeSyncDto {
  @IsUUID('4')
  readonly duoId!: string;

  @IsIn(LOUNGE_STATES)
  readonly state!: LoungeState;

  /** Current playhead position, in seconds. */
  @IsNumber()
  @Min(0)
  readonly positionSeconds!: number;
}

/** Lightweight Audio Orbit playback heartbeat relayed to the co-listener. */
export class OrbitHeartbeatDto {
  @IsUUID('4')
  readonly duoId!: string;

  /** Playhead position, in milliseconds. */
  @IsNumber()
  @Min(0)
  readonly positionMs!: number;

  @IsBoolean()
  readonly isPlaying!: boolean;
}
