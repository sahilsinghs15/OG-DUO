import { EventEmitter2 } from '@nestjs/event-emitter';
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
  wsEmit,
  wsNext,
} from './helpers/fixtures';

const PORT = 3105;
const BASE = `http://localhost:${PORT}/v1/audio-orbit`;
const URL = `http://localhost:${PORT}`;
const TRACK = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';

// Pre-seeded Odesli resolution → the suite never depends on the network.
const RESOLVED = {
  resolved: true,
  title: 'Never Gonna Give You Up',
  artist: 'Rick Astley',
  sourcePlatform: 'spotify',
  sourceUrl: TRACK,
  spotifyUrl: TRACK,
  appleMusicUrl: 'https://music.apple.com/us/album/x/1',
  youtubeUrl: null,
};

describe('Audio Orbit (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let redis: Redis;
  let bus: EventEmitter2;
  let A: string, B: string, C: string, duoId: string;
  const sockets: Socket[] = [];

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
    await redis.del(`orbit:session:${duoId}`, `orbit:listen:${duoId}`);
    // Seed the Odesli cache so resolution is deterministic & offline.
    await redis.set(`orbit:odesli:${TRACK}`, JSON.stringify(RESOLVED), 'EX', 600);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await redis.del(
      `orbit:session:${duoId}`,
      `orbit:listen:${duoId}`,
      `orbit:odesli:${TRACK}`,
    );
    await cleanupUsers(pg);
    await pg.end();
    await redis.quit();
    await app.close();
  });

  it('registers a session, resolves cross-platform links, pushes to the room', async () => {
    const sb = wsConnect(URL, accessToken(B));
    sockets.push(sb);
    await wsAwaitConnect(sb);
    await wsEmit(sb, 'duo:join', { duoId });
    const trackPush = wsNext(sb, 'orbit:track');

    const r = await api(BASE, 'POST', '/session', {
      token: accessToken(A),
      body: { duoId, trackUrl: TRACK },
    });
    expect(r.status).toBe(201);
    expect(r.body.resolved).toBe(true);
    expect(r.body.spotifyUrl).toContain('spotify');
    expect(r.body.appleMusicUrl).toContain('music.apple.com');
    expect(r.body.startedBy).toBe(A);

    const push = await trackPush;
    expect(push?.duoId).toBe(duoId);
  });

  it('reads the session (member) / forbids non-members (403)', async () => {
    const ok = await api(BASE, 'GET', `/${duoId}/session`, {
      token: accessToken(A),
    });
    expect(ok.status).toBe(200);
    expect(ok.body.sourceUrl).toBe(TRACK);

    const forbidden = await api(BASE, 'GET', `/${duoId}/session`, {
      token: accessToken(C),
    });
    expect(forbidden.status).toBe(403);
  });

  it('rejects a non-music URL (400)', async () => {
    const r = await api(BASE, 'POST', '/session', {
      token: accessToken(A),
      body: { duoId, trackUrl: 'https://example.com/song' },
    });
    expect(r.status).toBe(400);
  });

  it('relays playback heartbeats (orbit:heartbeat)', async () => {
    const sa = wsConnect(URL, accessToken(A));
    const sb = wsConnect(URL, accessToken(B));
    sockets.push(sa, sb);
    await wsAwaitConnect(sa);
    await wsAwaitConnect(sb);
    await wsEmit(sa, 'duo:join', { duoId });
    await wsEmit(sb, 'duo:join', { duoId });

    const hb = wsNext(sb, 'orbit:heartbeat');
    await wsEmit(sa, 'orbit:heartbeat', {
      duoId,
      positionMs: 4200,
      isPlaying: true,
    });
    expect((await hb)?.positionMs).toBe(4200);
  });

  it('awards synergy after sustained co-listening (300s milestone)', async () => {
    await redis.del(`orbit:listen:${duoId}`);
    const before = (await readDuo(pg, duoId))!.synergyScore;
    const t0 = Date.parse('2026-06-02T00:00:00Z');
    const beat = (sec: number) =>
      bus.emitAsync('realtime.orbit.heartbeat', {
        duoId,
        userId: A,
        positionMs: sec * 1000,
        isPlaying: true,
        at: t0 + sec * 1000,
      });

    await beat(0);
    for (let s = 30; s <= 300; s += 30) await beat(s); // 10 × 30s = 300s

    let score = before;
    for (let i = 0; i < 40; i++) {
      score = (await readDuo(pg, duoId))!.synergyScore;
      if (score >= before + 10) break;
      await wait(50);
    }
    expect(score).toBe(before + 10);
  });
});
