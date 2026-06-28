/** A single ranked row returned by the leaderboard read endpoints. */
export interface LeaderboardEntry {
  readonly rank: number;
  readonly duoId: string;
  readonly score: number;
  /** Display names of the two members, when resolvable. */
  readonly members: string[];
}

/** Summary returned by a flush run (used by the cron + tests). */
export interface FlushResult {
  readonly periodKey: string;
  readonly snapshotted: number;
  readonly logsWiped: number;
}
