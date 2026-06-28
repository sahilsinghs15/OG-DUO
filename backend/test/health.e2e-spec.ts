import { NestFastifyApplication } from '@nestjs/platform-fastify';

import { createTestApp } from './helpers/app';
import { api } from './helpers/fixtures';

const PORT = 3109;
const ROOT = `http://localhost:${PORT}`;

describe('Health + rate limiting (e2e)', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createTestApp(PORT);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /health', () => {
    it('reports ok with db + redis up (unversioned, public)', async () => {
      const r = await api(ROOT, 'GET', '/health');
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('ok');
      expect(r.body.db).toBe('up');
      expect(r.body.redis).toBe('up');
      expect(typeof r.body.uptimeSeconds).toBe('number');
      expect(typeof r.body.timestamp).toBe('string');
    });

    it('is NOT rate limited (frequent probes always pass)', async () => {
      const statuses = await Promise.all(
        Array.from({ length: 120 }, () =>
          api(ROOT, 'GET', '/health').then((r) => r.status),
        ),
      );
      expect(statuses.every((s) => s === 200)).toBe(true);
    });
  });

  describe('rate limiting', () => {
    it('caps a throttled route at 100/min per IP with 429s', async () => {
      const base = `${ROOT}/v1/auth`;
      const statuses = await Promise.all(
        Array.from({ length: 120 }, () =>
          api(base, 'GET', '/me').then((r) => r.status),
        ),
      );
      const tooMany = statuses.filter((s) => s === 429).length;
      const allowed = statuses.filter((s) => s !== 429).length;

      expect(tooMany).toBeGreaterThan(0); // limiter is active
      expect(allowed).toBeLessThanOrEqual(100); // cap respected
    });
  });
});
