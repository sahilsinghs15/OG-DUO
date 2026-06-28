import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Redis } from 'ioredis';
import { DataSource, In, Repository } from 'typeorm';

import { REDIS_CLIENT } from '../../redis/redis.constants';
import { Duo } from '../duo/entities/duo.entity';
import { DUO_SYNERGY_AWARD } from '../duo/events/synergy.events';
import { LeaderboardLog } from './entities/leaderboard-log.entity';
import { LeaderboardSnapshot } from './entities/leaderboard-snapshot.entity';
import type { SynergyAwardEvent } from '../duo/events/synergy.events';
import type { FlushResult, LeaderboardEntry } from './leaderboard.types';

/**
 * Aggregated Duo leaderboards.
 *
 * Hot ranking lives in Redis sorted-sets (one daily, one weekly), updated
 * on every `duo.synergy.award`. Each award also appends a raw intra-day
 * log row. At 5:00 AM IST the flush snapshots the top 100 into
 * `leaderboard_snapshots`, TRUNCATEs the raw logs, and clears the daily
 * ZSET — keeping infra at ~zero cost.
 */
@Injectable()
export class LeaderboardService {
  private readonly logger = new Logger(LeaderboardService.name);

  private static readonly DAILY_ZSET = 'leaderboard:zset:daily';
  private static readonly WEEKLY_ZSET = 'leaderboard:zset:weekly';
  private static readonly SNAPSHOT_TOP_N = 100;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @InjectRepository(LeaderboardSnapshot)
    private readonly snapshotRepo: Repository<LeaderboardSnapshot>,
    @InjectRepository(LeaderboardLog)
    private readonly logRepo: Repository<LeaderboardLog>,
    @InjectRepository(Duo)
    private readonly duoRepo: Repository<Duo>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Track synergy on both the daily and weekly boards, and append the
   * raw intra-day log. Same event DuoService consumes — listeners run
   * independently.
   */
  @OnEvent(DUO_SYNERGY_AWARD)
  async onSynergyAward(event: SynergyAwardEvent): Promise<void> {
    try {
      await this.redis
        .multi()
        .zincrby(LeaderboardService.DAILY_ZSET, event.points, event.duoId)
        .zincrby(LeaderboardService.WEEKLY_ZSET, event.points, event.duoId)
        .exec();
      await this.logRepo.insert({ duoId: event.duoId, points: event.points });
    } catch (error) {
      this.logger.error(
        `Leaderboard tracking failed for duo=${event.duoId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /** Top daily pairs (default/clamped to 100). */
  getDailyTop(limit = LeaderboardService.SNAPSHOT_TOP_N): Promise<LeaderboardEntry[]> {
    return this.top(LeaderboardService.DAILY_ZSET, limit);
  }

  /** Top weekly pairs (default/clamped to 100). */
  getWeeklyTop(limit = LeaderboardService.SNAPSHOT_TOP_N): Promise<LeaderboardEntry[]> {
    return this.top(LeaderboardService.WEEKLY_ZSET, limit);
  }

  /**
   * The scheduled 5:00 AM IST daily flush. The timezone is pinned to
   * Asia/Kolkata so it fires at 05:00 IST regardless of server locale.
   */
  @Cron('0 5 * * *', {
    name: 'daily-leaderboard-flush',
    timeZone: 'Asia/Kolkata',
  })
  async handleDailyFlush(): Promise<void> {
    const result = await this.flushDailyLeaderboard();
    this.logger.log(
      `Daily flush ${result.periodKey}: snapshotted ${result.snapshotted} pairs, wiped ${result.logsWiped} raw logs`,
    );
  }

  /**
   * Weekly rollover — runs Monday 05:30 IST, an off-peak slot staggered
   * 30 min after the daily flush so the two pipelines never contend.
   */
  @Cron('30 5 * * 1', {
    name: 'weekly-leaderboard-flush',
    timeZone: 'Asia/Kolkata',
  })
  async handleWeeklyFlush(): Promise<void> {
    const result = await this.flushWeeklyLeaderboard();
    this.logger.log(
      `Weekly flush ${result.periodKey}: snapshotted ${result.snapshotted} pairs`,
    );
  }

  /**
   * Back up the top 100 daily pairs into `leaderboard_snapshots`, wipe
   * the raw intra-day logs, then clear the daily ZSET. The DB writes run
   * in one transaction; Redis is only cleared AFTER it commits, so a DB
   * failure never loses the hot data.
   */
  async flushDailyLeaderboard(): Promise<FlushResult> {
    const periodKey = LeaderboardService.istDateKey();
    const rows = await this.buildSnapshotRows(
      LeaderboardService.DAILY_ZSET,
      'daily',
      periodKey,
    );

    let logsWiped = 0;
    await this.dataSource.transaction(async (manager) => {
      if (rows.length > 0) {
        await manager.getRepository(LeaderboardSnapshot).insert(rows);
      }
      logsWiped = await manager.getRepository(LeaderboardLog).count();
      // TRUNCATE — cheapest way to wipe the raw intra-day logs.
      await manager.getRepository(LeaderboardLog).clear();
    });

    // Only after the snapshot is durably committed do we drop the ZSET.
    await this.redis.del(LeaderboardService.DAILY_ZSET);

    return { periodKey, snapshotted: rows.length, logsWiped };
  }

  /**
   * Weekly equivalent: snapshot the top 100 weekly pairs, then clear the
   * weekly ZSET. Mirrors the daily pipeline (DB-commit-then-Redis-clear)
   * so a failure never loses the week's ranking. There are no raw weekly
   * logs to wipe — those are daily-scoped — so `logsWiped` is always 0.
   */
  async flushWeeklyLeaderboard(): Promise<FlushResult> {
    const periodKey = LeaderboardService.istWeekKey();
    const rows = await this.buildSnapshotRows(
      LeaderboardService.WEEKLY_ZSET,
      'weekly',
      periodKey,
    );

    await this.dataSource.transaction(async (manager) => {
      if (rows.length > 0) {
        await manager.getRepository(LeaderboardSnapshot).insert(rows);
      }
    });

    await this.redis.del(LeaderboardService.WEEKLY_ZSET);

    return { periodKey, snapshotted: rows.length, logsWiped: 0 };
  }

  // ── helpers ────────────────────────────────────────────────────────

  /** Read a ZSET's top-N and shape it into snapshot rows (ranked). */
  private async buildSnapshotRows(
    zsetKey: string,
    periodType: 'daily' | 'weekly',
    periodKey: string,
  ): Promise<Array<Partial<LeaderboardSnapshot>>> {
    const raw = await this.redis.zrevrange(
      zsetKey,
      0,
      LeaderboardService.SNAPSHOT_TOP_N - 1,
      'WITHSCORES',
    );

    const rows: Array<Partial<LeaderboardSnapshot>> = [];
    for (let i = 0; i < raw.length; i += 2) {
      rows.push({
        periodType,
        periodKey,
        rank: i / 2 + 1,
        duoId: raw[i],
        score: Number(raw[i + 1]),
      });
    }
    return rows;
  }

  /** Read a ZSET top-N and resolve each pair's member display names. */
  private async top(key: string, limit: number): Promise<LeaderboardEntry[]> {
    const safeLimit = Math.min(
      Math.max(1, limit),
      LeaderboardService.SNAPSHOT_TOP_N,
    );
    const raw = await this.redis.zrevrange(key, 0, safeLimit - 1, 'WITHSCORES');
    if (raw.length === 0) {
      return [];
    }

    const entries: Array<{ rank: number; duoId: string; score: number }> = [];
    for (let i = 0; i < raw.length; i += 2) {
      entries.push({ rank: i / 2 + 1, duoId: raw[i], score: Number(raw[i + 1]) });
    }

    // Resolve member names in one query.
    const duos = await this.duoRepo.find({
      where: { id: In(entries.map((e) => e.duoId)) },
      relations: { userOne: true, userTwo: true },
    });
    const namesByDuo = new Map<string, string[]>(
      duos.map((d) => [
        d.id,
        [d.userOne?.displayName, d.userTwo?.displayName].filter(
          (n): n is string => typeof n === 'string',
        ),
      ]),
    );

    return entries.map((e) => ({
      rank: e.rank,
      duoId: e.duoId,
      score: e.score,
      members: namesByDuo.get(e.duoId) ?? [],
    }));
  }

  /** Current calendar date in IST as `YYYY-MM-DD`. */
  private static istDateKey(): string {
    // en-CA formats as YYYY-MM-DD; timeZone pins it to IST.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  /** Current ISO week in IST as `YYYY-Www` (e.g. `2026-W26`). */
  private static istWeekKey(): string {
    // Shift into IST wall-clock so the week boundary is evaluated in IST.
    const ist = new Date(Date.now() + 330 * 60_000);
    const d = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
    );
    // ISO 8601: week belongs to the year of its Thursday.
    const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
    d.setUTCDate(d.getUTCDate() - dayNum + 3); // move to that week's Thursday
    const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
    const week =
      1 +
      Math.round(
        ((d.getTime() - firstThursday.getTime()) / 86_400_000 -
          3 +
          ((firstThursday.getUTCDay() + 6) % 7)) /
          7,
      );
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }
}
