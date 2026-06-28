import { EventEmitter2 } from '@nestjs/event-emitter';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';
import { Redis } from 'ioredis';

import { createTestApp } from './helpers/app';
import {
  accessToken,
  api,
  cleanupUsers,
  newPg,
  newRedis,
  readDuo,
  seedDuo,
  seedUser,
  uuid,
  wait,
} from './helpers/fixtures';

const PORT = 3103;
const BASE = `http://localhost:${PORT}/v1/lounge`;
const VIDEO = 'dQw4w9WgXcQ';

describe('YouTube Lounge (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let redis: Redis;
  let bus: EventEmitter2;
  let A: string, B: string, C: string, duoId: string;

  beforeAll(async () => {
    app = await createTestApp(PORT);
    bus = app.get(EventEmitter2);
    pg = newPg();
    redis = newRedis();
    await pg.connect();
    await cleanupUsers(pg);
    A = uuid();
    B = uuid();
    C = uuid();
    await seedUser(pg, A);
    await seedUser(pg, B);
    await seedUser(pg, C);
    duoId = await seedDuo(pg, A, B);
    await redis.del(`lounge:session:${duoId}`);
  });

  afterAll(async () => {
    await redis.del(`lounge:session:${duoId}`);
    await cleanupUsers(pg);
    await pg.end();
    await redis.quit();
    await app.close();
  });

  describe('session controller', () => {
    it('starts a session (member only)', async () => {
      const r = await api(BASE, 'PUT', `/${duoId}/session`, {
        token: accessToken(A),
        body: { videoId: VIDEO },
      });
      expect(r.status).toBe(200);
      expect(r.body.videoId).toBe(VIDEO);
      expect(r.body.state).toBe('idle');
    });

    it('reads the session', async () => {
      const r = await api(BASE, 'GET', `/${duoId}/session`, {
        token: accessToken(A),
      });
      expect(r.status).toBe(200);
      expect(r.body.videoId).toBe(VIDEO);
    });

    it('forbids a non-member (403)', async () => {
      const r = await api(BASE, 'GET', `/${duoId}/session`, {
        token: accessToken(C),
      });
      expect(r.status).toBe(403);
    });

    it('rejects an invalid videoId (400)', async () => {
      const r = await api(BASE, 'PUT', `/${duoId}/session`, {
        token: accessToken(A),
        body: { videoId: 'bad' },
      });
      expect(r.status).toBe(400);
    });

    it('ends the session (204) then 404', async () => {
      const del = await api(BASE, 'DELETE', `/${duoId}/session`, {
        token: accessToken(A),
      });
      expect(del.status).toBe(204);
      const get = await api(BASE, 'GET', `/${duoId}/session`, {
        token: accessToken(A),
      });
      expect(get.status).toBe(404);
    });
  });

  describe('synergy trigger (continuous co-watching)', () => {
    it('awards synergy after a 300s milestone and resets/floors correctly', async () => {
      await redis.del(`lounge:session:${duoId}`);
      const t0 = Date.parse('2026-06-01T00:00:00Z');
      const sync = (state: string, sec: number) =>
        bus.emitAsync('realtime.lounge.sync', {
          duoId,
          userId: A,
          state,
          positionSeconds: sec,
          at: t0 + sec * 1000,
        });

      // 6 beats, 60s apart → 300s of continuous play → one milestone (+10).
      for (const s of [0, 60, 120, 180, 240, 300]) await sync('play', s);

      // synergy award is fire-and-forget downstream — poll for it.
      let score = 0;
      for (let i = 0; i < 40; i++) {
        score = (await readDuo(pg, duoId))!.synergyScore;
        if (score >= 10) break;
        await wait(50);
      }
      expect(score).toBe(10);

      const session = await redis.hgetall(`lounge:session:${duoId}`);
      expect(Number(session.milestonesAwarded)).toBe(1);
      expect(Math.round(Number(session.watchSeconds))).toBe(300);
    });
  });
});
