import { EventEmitter2 } from '@nestjs/event-emitter';
import { SchedulerRegistry } from '@nestjs/schedule';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';
import { Redis } from 'ioredis';

import { createTestApp } from './helpers/app';
import { LeaderboardService } from '../src/modules/leaderboard/leaderboard.service';
import {
  cleanupUsers,
  newPg,
  newRedis,
  seedDuo,
  seedUser,
  uuid,
} from './helpers/fixtures';

const PORT = 3106;
const DAILY = 'leaderboard:zset:daily';
const WEEKLY = 'leaderboard:zset:weekly';

const istDateKey = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const istWeekKey = (): string => {
  const ist = new Date(Date.now() + 330 * 60000);
  const d = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const ft = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(
      ((d.getTime() - ft.getTime()) / 86400000 -
        3 +
        ((ft.getUTCDay() + 6) % 7)) /
        7,
    );
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

describe('Aggregated Leaderboards (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let redis: Redis;
  let bus: EventEmitter2;
  let svc: LeaderboardService;
  let sched: SchedulerRegistry;
  let dA: string, dB: string, dC: string;

  const dayKey = istDateKey();
  const weekKey = istWeekKey();

  beforeAll(async () => {
    app = await createTestApp(PORT);
    bus = app.get(EventEmitter2);
    svc = app.get(LeaderboardService);
    sched = app.get(SchedulerRegistry);
    pg = newPg();
    redis = newRedis();
    await pg.connect();
    await cleanupUsers(pg);
    await redis.del(DAILY, WEEKLY);
    await pg.query('TRUNCATE leaderboard_logs');
    await pg.query(
      'DELETE FROM leaderboard_snapshots WHERE "periodKey" = ANY($1)',
      [[dayKey, weekKey]],
    );

    const mkDuo = async (): Promise<string> => {
      const a = uuid();
      const b = uuid();
      await seedUser(pg, a);
      await seedUser(pg, b);
      return seedDuo(pg, a, b);
    };
    dA = await mkDuo();
    dB = await mkDuo();
    dC = await mkDuo();
  });

  afterAll(async () => {
    await redis.del(DAILY, WEEKLY);
    await pg.query('TRUNCATE leaderboard_logs');
    await pg.query(
      'DELETE FROM leaderboard_snapshots WHERE "periodKey" = ANY($1)',
      [[dayKey, weekKey]],
    );
    await cleanupUsers(pg);
    await pg.end();
    await redis.quit();
    await app.close();
  });

  const award = (duoId: string, points: number) =>
    bus.emitAsync('duo.synergy.award', { duoId, points });

  it('tracks synergy into daily + weekly ZSETs and ranks correctly', async () => {
    await award(dA, 40);
    await award(dB, 90);
    await award(dC, 70);
    await award(dA, 5); // dA = 45

    expect(await redis.zcard(DAILY)).toBe(3);
    expect(await redis.zcard(WEEKLY)).toBe(3);

    const top = await svc.getDailyTop(10);
    expect(top[0]).toMatchObject({ duoId: dB, score: 90, rank: 1 });
    expect(top[1]).toMatchObject({ duoId: dC, score: 70, rank: 2 });
    expect(top[2]).toMatchObject({ duoId: dA, score: 45, rank: 3 });
    expect(top[0].members.length).toBe(2);
  });

  it('registers the daily + weekly flush crons', () => {
    expect(sched.getCronJob('daily-leaderboard-flush')).toBeDefined();
    expect(sched.getCronJob('weekly-leaderboard-flush')).toBeDefined();
  });

  it('daily flush snapshots top pairs, wipes raw logs, clears daily ZSET', async () => {
    const logsBefore = Number(
      (await pg.query('SELECT count(*)::int n FROM leaderboard_logs')).rows[0].n,
    );
    expect(logsBefore).toBeGreaterThanOrEqual(4);

    const res = await svc.flushDailyLeaderboard();
    expect(res.periodKey).toBe(dayKey);
    expect(res.snapshotted).toBe(3);
    expect(res.logsWiped).toBe(logsBefore);

    const snaps = (
      await pg.query(
        'SELECT "periodType",rank,"duoId",score FROM leaderboard_snapshots WHERE "periodKey"=$1 ORDER BY rank',
        [dayKey],
      )
    ).rows;
    expect(snaps).toHaveLength(3);
    expect(snaps[0]).toMatchObject({ periodType: 'daily', duoId: dB });
    expect(
      Number(
        (await pg.query('SELECT count(*)::int n FROM leaderboard_logs')).rows[0]
          .n,
      ),
    ).toBe(0);
    expect(await redis.zcard(DAILY)).toBe(0);
    // Weekly ZSET is untouched by the daily flush.
    expect(await redis.zcard(WEEKLY)).toBe(3);
  });

  it('weekly flush snapshots an ISO-week and clears only the weekly ZSET', async () => {
    const res = await svc.flushWeeklyLeaderboard();
    expect(res.periodKey).toBe(weekKey);
    expect(res.snapshotted).toBe(3);

    const snaps = (
      await pg.query(
        'SELECT "periodType","duoId" FROM leaderboard_snapshots WHERE "periodKey"=$1',
        [weekKey],
      )
    ).rows;
    expect(snaps).toHaveLength(3);
    expect(snaps.every((s) => s.periodType === 'weekly')).toBe(true);
    expect(await redis.zcard(WEEKLY)).toBe(0);
  });
});
