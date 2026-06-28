import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Duo } from '../entities/duo.entity';

/** Idle threshold: a bond is "idle" after 24h with no interaction. */
const IDLE_HOURS = 24;
/** Multiplier applied to the score on decay (−5%). */
const DECAY_FACTOR = 0.95;

/**
 * Synergy time-decay engine.
 *
 * Runs nightly at 3:00 AM IST and applies a −5% penalty to the
 * `synergyScore` of every Duo that has been idle for ≥24h, flooring at
 * 0 and resetting the streak. The whole thing is a single set-based
 * `UPDATE` executed in Postgres — no rows are ever loaded into Node, so
 * it scales to millions of bonds with constant memory.
 */
@Injectable()
export class SynergyDecayTask {
  private readonly logger = new Logger(SynergyDecayTask.name);

  constructor(
    @InjectRepository(Duo)
    private readonly duoRepository: Repository<Duo>,
  ) {}

  @Cron('0 3 * * *', {
    name: 'synergy-decay',
    timeZone: 'Asia/Kolkata',
  })
  async handleNightlyDecay(): Promise<void> {
    try {
      const affected = await this.decayIdleDuos();
      this.logger.log(`Synergy decay applied to ${affected} idle duo(s)`);
    } catch (error) {
      this.logger.error(
        `Synergy decay run failed: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Decay all idle bonds in one query. Returns the number of rows hit.
   * Exposed (not private) so it can be invoked directly in tests or via
   * an admin trigger without waiting for the cron window.
   *
   * - `synergyScore` ← GREATEST(score * 0.95, 0)  (never below 0)
   * - `streakCount`  ← 0                          (idle breaks the streak)
   * - cutoff computed in SQL (`now() - interval`) so it always reflects
   *   the DB clock, not the Node process clock.
   */
  async decayIdleDuos(): Promise<number> {
    const result = await this.duoRepository
      .createQueryBuilder()
      .update(Duo)
      .set({
        synergyScore: () => `GREATEST("synergyScore" * ${DECAY_FACTOR}, 0)`,
        streakCount: 0,
        updatedAt: () => 'now()',
      })
      .where(
        `"lastInteractionTimestamp" < (now() - interval '${IDLE_HOURS} hours')`,
      )
      .execute();

    return result.affected ?? 0;
  }
}
