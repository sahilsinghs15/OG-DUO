import { randomBytes } from 'node:crypto';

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
  seedUser,
  uuid,
} from './helpers/fixtures';

const PORT = 3101;
const BASE = `http://localhost:${PORT}/v1/auth`;

describe('Auth (e2e)', () => {
  let app: NestFastifyApplication;
  let pg: Client;
  let redis: Redis;

  beforeAll(async () => {
    app = await createTestApp(PORT);
    pg = newPg();
    redis = newRedis();
    await pg.connect();
    await cleanupUsers(pg);
  });

  afterAll(async () => {
    await cleanupUsers(pg);
    await pg.end();
    await redis.quit();
    await app.close();
  });

  describe('POST /v1/auth/google', () => {
    it('rejects an empty body (400)', async () => {
      const r = await api(BASE, 'POST', '/google', { body: {} });
      expect(r.status).toBe(400);
    });

    it('rejects a non-JWT idToken (400)', async () => {
      const r = await api(BASE, 'POST', '/google', {
        body: { idToken: 'not-a-jwt' },
      });
      expect(r.status).toBe(400);
    });

    it('rejects a well-formed but fake Google token (401)', async () => {
      const r = await api(BASE, 'POST', '/google', {
        body: {
          idToken:
            'eyJhbGciOiJSUzI1NiIsImtpZCI6IjEifQ.eyJzdWIiOiIxMjMifQ.fakesig',
        },
      });
      expect(r.status).toBe(401);
    });
  });

  describe('GET /v1/auth/me', () => {
    it('rejects a missing token (401)', async () => {
      const r = await api(BASE, 'GET', '/me');
      expect(r.status).toBe(401);
    });

    it('returns the principal for a valid token (200)', async () => {
      const id = uuid();
      const r = await api(BASE, 'GET', '/me', { token: accessToken(id) });
      expect(r.status).toBe(200);
      expect(r.body.id).toBe(id);
    });
  });

  describe('refresh + logout lifecycle', () => {
    it('rotates the pair, reuse-detects the old token, and revokes on logout', async () => {
      const userId = uuid();
      await seedUser(pg, userId);

      // Seed a refresh token exactly as TokenService persists it.
      const seed = randomBytes(48).toString('base64url');
      await redis
        .multi()
        .set(`auth:refresh:${userId}`, seed, 'EX', 2_592_000)
        .set(`auth:refresh:lookup:${seed}`, userId, 'EX', 2_592_000)
        .exec();

      const r1 = await api(BASE, 'POST', '/refresh', {
        body: { refreshToken: seed },
      });
      expect(r1.status).toBe(200);
      expect(r1.body.user.id).toBe(userId);
      const rotated = r1.body.tokens.refreshToken as string;
      expect(rotated).not.toBe(seed);

      // Reusing the consumed token is rejected.
      const r2 = await api(BASE, 'POST', '/refresh', {
        body: { refreshToken: seed },
      });
      expect(r2.status).toBe(401);

      // Logout revokes the session.
      const r3 = await api(BASE, 'POST', '/logout', {
        token: r1.body.tokens.accessToken,
      });
      expect(r3.status).toBe(200);
      expect(r3.body.success).toBe(true);

      // The rotated token no longer works post-logout.
      const r4 = await api(BASE, 'POST', '/refresh', {
        body: { refreshToken: rotated },
      });
      expect(r4.status).toBe(401);
    });
  });
});
