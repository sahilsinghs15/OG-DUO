import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Raw intra-day synergy log — one append-only row per awarded event.
 *
 * This is the "raw intra-day log" the 5:00 AM IST flush WIPES entirely
 * (TRUNCATE) after snapshotting the leaders, keeping the DB footprint at
 * ~zero. No foreign key: it's high-write, short-lived, and never joined.
 */
@Entity({ name: 'leaderboard_logs' })
@Index('IDX_lblog_created', ['createdAt'])
export class LeaderboardLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  duoId!: string;

  @Column({ type: 'integer' })
  points!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
