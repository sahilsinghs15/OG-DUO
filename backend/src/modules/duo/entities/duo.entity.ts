import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../user/entities/user.entity';

/**
 * A Duo is the bond between exactly two users — the relationship-centric
 * core of OG Duo. It carries the live engagement signals that drive the
 * Synergy Streak widget and the aggregated leaderboards.
 *
 * Pair identity & ordering
 * ------------------------
 * A bond is undirected: {A,B} === {B,A}. To make that a hard database
 * invariant (and keep validation a single index probe), we store the
 * pair in a CANONICAL order — `userOneId` MUST always be the
 * lexicographically smaller UUID. Two guarantees enforce this:
 *   - CHECK (userOneId < userTwoId): blocks self-pairs AND reversed dupes
 *   - UNIQUE (userOneId, userTwoId): blocks duplicate bonds
 * Together they make "does this pair already exist?" an O(log n),
 * sub-millisecond unique-index lookup with no application-level scanning.
 */
@Entity({ name: 'duos' })
@Check('CHK_duos_canonical_pair', '"userOneId" < "userTwoId"')
@Index('UQ_duos_pair', ['userOneId', 'userTwoId'], { unique: true })
@Index('IDX_duos_user_one', ['userOneId'])
@Index('IDX_duos_user_two', ['userTwoId'])
export class Duo {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Canonical "smaller" member of the pair. */
  @Column({ type: 'uuid' })
  userOneId!: string;

  /** Canonical "larger" member of the pair. */
  @Column({ type: 'uuid' })
  userTwoId!: string;

  // Referential integrity to users; cascade so a deleted user tears down
  // their bonds. Relations are lazy-by-omission (not eager) — the raw
  // id columns above are what hot validation paths read.
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userOneId' })
  userOne?: User;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userTwoId' })
  userTwo?: User;

  /**
   * Time-decayed relationship score powering the Synergy Streak widget.
   * Double precision so the decay function can apply fractional drops.
   */
  @Column({ type: 'double precision', default: 0 })
  synergyScore!: number;

  /** Consecutive-day interaction streak; resets when a day is missed. */
  @Column({ type: 'integer', default: 0 })
  streakCount!: number;

  /**
   * Timestamp of the most recent interaction. The Synergy decay job and
   * the 24h streak-break check both read this; indexed-by-time scans can
   * be added later if the decay sweep needs them.
   */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastInteractionTimestamp!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
