import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';
import { Redis } from 'ioredis';
import { Socket } from 'socket.io-client';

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
  wsAwaitConnect,
  wsConnect,
  wsNext,
} from './helpers/fixtures';

const PORT = 3104;
const BASE = `http://localhost:${PORT}/v1/beacons`;
const URL = `http://localhost:${PORT}`;

describe('Duo Beacons (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let redis: Redis;
  let A: string, B: string, D: string, duoId: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    app = await createTestApp(PORT);
    pg = newPg();
    redis = newRedis();
    await pg.connect();
    await cleanupUsers(pg);
    A = uuid();
    B = uuid();
    D = uuid();
    await seedUser(pg, A);
    await seedUser(pg, B);
    await seedUser(pg, D);
    duoId = await seedDuo(pg, A, B);
    await redis.del(`beacon:limit:${A}:${B}`);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await redis.del(`beacon:limit:${A}:${B}`);
    await cleanupUsers(pg);
    await pg.end();
    await redis.quit();
    await app.close();
  });

  const send = (token: string | undefined, partnerId: unknown) =>
    api(BASE, 'POST', '/send', { token, body: { partnerId } });

  it('delivers a beacon, pushes to the partner, and counts down remaining', async () => {
    const sb = wsConnect(URL, accessToken(B));
    sockets.push(sb);
    await wsAwaitConnect(sb);
    const push = wsNext(sb, 'beacon:received');

    const r = await send(accessToken(A), B);
    expect(r.status).toBe(200);
    expect(r.body.remaining).toBe(4);

    const received = await push;
    expect(received?.from).toBe(A);
    expect(received?.duoId).toBe(duoId);
  });

  it('enforces the 5/day cap with a 429', async () => {
    for (let i = 2; i <= 5; i++) {
      const r = await send(accessToken(A), B);
      expect(r.status).toBe(200);
      expect(r.body.remaining).toBe(5 - i);
    }
    const sixth = await send(accessToken(A), B);
    expect(sixth.status).toBe(429);
  });

  it('persists the quota counter with a TTL (resets at 5 AM IST)', async () => {
    const count = Number(await redis.get(`beacon:limit:${A}:${B}`));
    const ttl = await redis.ttl(`beacon:limit:${A}:${B}`);
    expect(count).toBe(5);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(86400);
  });

  it('awards +5 synergy per delivered beacon (×5 = 25)', async () => {
    let score = 0;
    for (let i = 0; i < 40; i++) {
      score = (await readDuo(pg, duoId))!.synergyScore;
      if (score >= 25) break;
      await wait(50);
    }
    expect(score).toBe(25);
  });

  it('rejects self / non-bonded / unauthenticated / invalid', async () => {
    expect((await send(accessToken(A), A)).status).toBe(400);
    expect((await send(accessToken(A), D)).status).toBe(404);
    expect((await send(undefined, B)).status).toBe(401);
    expect((await send(accessToken(A), 'not-a-uuid')).status).toBe(400);
  });

  it('holds the cap under a concurrent burst (exactly 5 succeed)', async () => {
    const X = uuid();
    const Y = uuid();
    await seedUser(pg, X);
    await seedUser(pg, Y);
    await seedDuo(pg, X, Y);
    await redis.del(`beacon:limit:${X}:${Y}`);

    const statuses = await Promise.all(
      Array.from({ length: 10 }, () => send(accessToken(X), Y).then((r) => r.status)),
    );
    expect(statuses.filter((s) => s === 200).length).toBe(5);
    expect(statuses.filter((s) => s === 429).length).toBe(5);
    expect(Number(await redis.get(`beacon:limit:${X}:${Y}`))).toBe(5);
    await redis.del(`beacon:limit:${X}:${Y}`);
  });
});
