import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type LeaderboardPeriod = 'daily' | 'weekly';

/**
 * A lightweight historical record of a top-ranked pair at flush time.
 * One row per ranked pair (top 100), written by the 5:00 AM IST flush.
 *
 * Intentionally has NO foreign key to `duos`: snapshots are immutable
 * history and must survive even if the bond is later deleted.
 */
@Entity({ name: 'leaderboard_snapshots' })
@Index('IDX_lbs_period', ['periodType', 'periodKey'])
export class LeaderboardSnapshot {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** 'daily' | 'weekly'. */
  @Column({ type: 'varchar', length: 16 })
  periodType!: LeaderboardPeriod;

  /** The period this snapshot closed, e.g. '2026-06-28' (IST). */
  @Column({ type: 'varchar', length: 32 })
  periodKey!: string;

  /** 1-based rank within the period. */
  @Column({ type: 'integer' })
  rank!: number;

  /** The ranked pair. */
  @Column({ type: 'uuid' })
  duoId!: string;

  /** Cumulative synergy points for the period. */
  @Column({ type: 'double precision' })
  score!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  capturedAt!: Date;
}
