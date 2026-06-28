import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';
import { Socket } from 'socket.io-client';

import { createTestApp } from './helpers/app';
import {
  accessToken,
  cleanupUsers,
  newPg,
  seedDuo,
  seedUser,
  uuid,
  wait,
  wsAwaitConnect,
  wsConnect,
  wsEmit,
  wsNext,
} from './helpers/fixtures';

const PORT = 3108;
const URL = `http://localhost:${PORT}`;

describe('Realtime gateway + Spark (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let A: string, B: string, C: string, duoId: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    app = await createTestApp(PORT);
    pg = newPg();
    await pg.connect();
    await cleanupUsers(pg);
    A = uuid();
    B = uuid();
    C = uuid();
    await seedUser(pg, A);
    await seedUser(pg, B);
    await seedUser(pg, C);
    duoId = await seedDuo(pg, A, B);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await cleanupUsers(pg);
    await pg.end();
    await app.close();
  });

  const connect = (uid: string): Socket => {
    const s = wsConnect(URL, accessToken(uid));
    sockets.push(s);
    return s;
  };

  it('rejects an unauthenticated handshake', async () => {
    const s = wsConnect(URL, 'garbage-token');
    sockets.push(s);
    let disconnected = false;
    s.on('disconnect', () => {
      disconnected = true;
    });
    await wsAwaitConnect(s).catch(() => undefined);
    await wait(800);
    expect(disconnected || !s.connected).toBe(true);
  });

  it('lets a member join the duo room (duo:join ack)', async () => {
    const sa = connect(A);
    await wsAwaitConnect(sa);
    const r = await wsEmit(sa, 'duo:join', { duoId });
    expect(r.ack?.ok).toBe(true);
    expect(r.ack?.room).toBe(`duo_room_${duoId}`);
  });

  it('rejects a non-member joining (exception)', async () => {
    const sc = connect(C);
    await wsAwaitConnect(sc);
    const r = await wsEmit(sc, 'duo:join', { duoId });
    expect(r.exception).toBeTruthy();
  });

  it('relays Spark messages + typing between members', async () => {
    const sa = connect(A);
    const sb = connect(B);
    await wsAwaitConnect(sa);
    await wsAwaitConnect(sb);
    await wsEmit(sa, 'duo:join', { duoId });
    await wsEmit(sb, 'duo:join', { duoId });

    const msg = wsNext(sb, 'spark:message');
    const ack = await wsEmit(sa, 'spark:message', { duoId, text: 'hi there' });
    expect(ack.ack?.ok).toBe(true);
    const received = await msg;
    expect(received?.from).toBe(A);
    expect(received?.text).toBe('hi there');

    const typing = wsNext(sb, 'spark:typing');
    await wsEmit(sa, 'spark:typing', { duoId, isTyping: true });
    expect((await typing)?.isTyping).toBe(true);
  });

  it('relays Lounge + Audio Orbit coordinate frames', async () => {
    const sa = connect(A);
    const sb = connect(B);
    await wsAwaitConnect(sa);
    await wsAwaitConnect(sb);
    await wsEmit(sa, 'duo:join', { duoId });
    await wsEmit(sb, 'duo:join', { duoId });

    const lounge = wsNext(sb, 'lounge:sync');
    await wsEmit(sa, 'lounge:sync', {
      duoId,
      state: 'play',
      positionSeconds: 12,
    });
    expect((await lounge)?.state).toBe('play');

    const orbit = wsNext(sb, 'orbit:heartbeat');
    await wsEmit(sa, 'orbit:heartbeat', {
      duoId,
      positionMs: 5000,
      isPlaying: true,
    });
    expect((await orbit)?.positionMs).toBe(5000);
  });

  it('validates Spark payloads and gates relays on room membership', async () => {
    const sa = connect(A);
    await wsAwaitConnect(sa);

    // not joined → relay rejected
    const notJoined = await wsEmit(sa, 'spark:message', { duoId, text: 'x' });
    expect(notJoined.exception).toBeTruthy();

    // join, then send an invalid payload (missing text)
    await wsEmit(sa, 'duo:join', { duoId });
    const invalid = await wsEmit(sa, 'spark:message', { duoId });
    expect(invalid.exception).toBeTruthy();
  });
});
