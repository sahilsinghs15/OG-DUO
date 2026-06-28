import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';

import { createTestApp } from './helpers/app';
import {
  accessToken,
  api,
  cleanupUsers,
  newPg,
  seedUser,
  sortPair,
  uuid,
} from './helpers/fixtures';

const PORT = 3102;
const BASE = `http://localhost:${PORT}/v1/duos`;

describe('Duos (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let A: string, B: string, C: string;

  beforeAll(async () => {
    app = await createTestApp(PORT);
    pg = newPg();
    await pg.connect();
    await cleanupUsers(pg);
    [A, B] = sortPair(uuid(), uuid()); // A < B
    C = uuid();
    await seedUser(pg, A, 'Alice');
    await seedUser(pg, B, 'Bob');
    await seedUser(pg, C, 'Cara');
  });

  afterAll(async () => {
    await cleanupUsers(pg);
    await pg.end();
    await app.close();
  });

  let duoId: string;

  it('creates a bond in canonical order (201)', async () => {
    const r = await api(BASE, 'POST', '/bond', {
      token: accessToken(A),
      body: { partnerId: B },
    });
    expect(r.status).toBe(201);
    expect(r.body.partner.id).toBe(B);
    expect(r.body.synergyScore).toBe(0);
    duoId = r.body.id;

    const row = (
      await pg.query('SELECT "userOneId","userTwoId" FROM duos WHERE id=$1', [
        duoId,
      ])
    ).rows[0];
    expect(row.userOneId).toBe(A);
    expect(row.userTwoId).toBe(B);
  });

  it('is idempotent — re-bonding returns the same duo', async () => {
    const r = await api(BASE, 'POST', '/bond', {
      token: accessToken(A),
      body: { partnerId: B },
    });
    expect(r.body.id).toBe(duoId);
  });

  it('resolves the partner from the other member’s perspective', async () => {
    const r = await api(BASE, 'POST', '/bond', {
      token: accessToken(B),
      body: { partnerId: A },
    });
    expect(r.body.id).toBe(duoId);
    expect(r.body.partner.id).toBe(A);
  });

  it('rejects self-bonding (400)', async () => {
    const r = await api(BASE, 'POST', '/bond', {
      token: accessToken(A),
      body: { partnerId: A },
    });
    expect(r.status).toBe(400);
  });

  it('rejects an unknown partner (404)', async () => {
    const r = await api(BASE, 'POST', '/bond', {
      token: accessToken(A),
      body: { partnerId: uuid() },
    });
    expect(r.status).toBe(404);
  });

  it('rejects an invalid partnerId (400)', async () => {
    const r = await api(BASE, 'POST', '/bond', {
      token: accessToken(A),
      body: { partnerId: 'not-a-uuid' },
    });
    expect(r.status).toBe(400);
  });

  it('lists the caller’s active spaces', async () => {
    const r = await api(BASE, 'GET', '', { token: accessToken(A) });
    expect(r.status).toBe(200);
    expect(
      r.body.some((s: any) => s.id === duoId && s.partner.id === B),
    ).toBe(true);
  });

  it('returns 403 for a non-member reading the space', async () => {
    const r = await api(BASE, 'GET', `/${duoId}`, { token: accessToken(C) });
    expect(r.status).toBe(403);
  });

  it('returns the space for a member', async () => {
    const r = await api(BASE, 'GET', `/${duoId}`, { token: accessToken(A) });
    expect(r.status).toBe(200);
    expect(r.body.partner.id).toBe(B);
  });

  it('requires authentication (401)', async () => {
    const r = await api(BASE, 'GET', '');
    expect(r.status).toBe(401);
  });
});
