import { SchedulerRegistry } from '@nestjs/schedule';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';

import { createTestApp } from './helpers/app';
import { SynergyDecayTask } from '../src/modules/duo/tasks/decay.task';
import {
  cleanupUsers,
  newPg,
  readDuo,
  seedDuo,
  seedUser,
  uuid,
} from './helpers/fixtures';

const PORT = 3107;
const hoursAgo = (h: number): string =>
  new Date(Date.now() - h * 3600 * 1000).toISOString();

describe('Synergy time-decay (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let task: SynergyDecayTask;
  let sched: SchedulerRegistry;
  let idle: string, recent: string, zero: string, small: string;

  const mkDuo = async (
    score: number,
    streak: number,
    lastIso: string,
  ): Promise<string> => {
    const a = uuid();
    const b = uuid();
    await seedUser(pg, a);
    await seedUser(pg, b);
    const [u1, u2] = a < b ? [a, b] : [b, a];
    const id = uuid();
    await pg.query(
      'INSERT INTO duos (id,"userOneId","userTwoId","synergyScore","streakCount","lastInteractionTimestamp") VALUES ($1,$2,$3,$4,$5,$6)',
      [id, u1, u2, score, streak, lastIso],
    );
    return id;
  };

  beforeAll(async () => {
    app = await createTestApp(PORT);
    task = app.get(SynergyDecayTask);
    sched = app.get(SchedulerRegistry);
    pg = newPg();
    await pg.connect();
    await cleanupUsers(pg);
    idle = await mkDuo(100, 7, hoursAgo(25));
    recent = await mkDuo(100, 7, hoursAgo(1));
    zero = await mkDuo(0, 3, hoursAgo(30));
    small = await mkDuo(2, 1, hoursAgo(48));
  });

  afterAll(async () => {
    await cleanupUsers(pg);
    await pg.end();
    await app.close();
  });

  it('registers the 3 AM IST decay cron', () => {
    expect(sched.getCronJob('synergy-decay')).toBeDefined();
  });

  it('decays only idle (>24h) bonds by 5%, floors at 0, resets streaks', async () => {
    const affected = await task.decayIdleDuos();
    expect(affected).toBe(3); // idle, zero, small (not recent)

    expect(await readDuo(pg, idle)).toEqual({ synergyScore: 95, streakCount: 0 });
    expect(await readDuo(pg, recent)).toEqual({
      synergyScore: 100,
      streakCount: 7,
    });
    expect(await readDuo(pg, zero)).toEqual({ synergyScore: 0, streakCount: 0 });
    expect(await readDuo(pg, small)).toEqual({
      synergyScore: 1.9,
      streakCount: 0,
    });
  });

  it('never produces a negative score on repeated runs', async () => {
    await task.decayIdleDuos();
    expect((await readDuo(pg, zero))!.synergyScore).toBe(0);
  });
});
