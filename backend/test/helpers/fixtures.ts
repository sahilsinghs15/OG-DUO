import { randomUUID } from 'node:crypto';

import { Redis } from 'ioredis';
import * as jwt from 'jsonwebtoken';
import { Client } from 'pg';
import { io, Socket } from 'socket.io-client';

/** Marker every test row uses, so cleanup is a single LIKE delete. */
export const TEST_EMAIL_DOMAIN = 'e2e.test';

const JWT_SECRET =
  process.env.JWT_SECRET ?? 'og_duo_local_secure_development_jwt_secret_key_2026';

// ── infra clients (point at the same local Supabase PG + Docker Redis) ──

export const newPg = (): Client =>
  new Client({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 54322),
    user: process.env.DB_USERNAME ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'postgres',
  });

export const newRedis = (): Redis =>
  new Redis({
    host: process.env.REDIS_HOST ?? '127.0.0.1',
    port: Number(process.env.REDIS_PORT ?? 63799),
    maxRetriesPerRequest: null,
  });

// ── small utilities ────────────────────────────────────────────────────

export const uuid = (): string => randomUUID();
export const wait = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/** Canonical (smaller-first) pair, matching the DB CHECK + DuoService. */
export const sortPair = (a: string, b: string): [string, string] =>
  a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a];

/** Sign an access token with the same secret the app verifies against. */
export const accessToken = (
  userId: string,
  email = `${userId}@${TEST_EMAIL_DOMAIN}`,
): string => jwt.sign({ sub: userId, email, name: 'E2E' }, JWT_SECRET, {
  expiresIn: '15m',
});

// ── DB fixtures ──────────────────────────────────────────────────────────

export async function seedUser(
  pg: Client,
  id: string,
  displayName = 'E2E',
): Promise<void> {
  await pg.query(
    'INSERT INTO users (id,"googleSub",email,"displayName") VALUES ($1,$2,$3,$4)',
    [id, `g-${id}`, `${id}@${TEST_EMAIL_DOMAIN}`, displayName],
  );
}

export async function seedDuo(
  pg: Client,
  userA: string,
  userB: string,
): Promise<string> {
  const [u1, u2] = sortPair(userA, userB);
  const id = uuid();
  await pg.query(
    'INSERT INTO duos (id,"userOneId","userTwoId") VALUES ($1,$2,$3)',
    [id, u1, u2],
  );
  return id;
}

export async function readDuo(
  pg: Client,
  duoId: string,
): Promise<{ synergyScore: number; streakCount: number } | undefined> {
  const r = await pg.query(
    'SELECT "synergyScore" s, "streakCount" k FROM duos WHERE id=$1',
    [duoId],
  );
  return r.rows[0]
    ? { synergyScore: Number(r.rows[0].s), streakCount: r.rows[0].k }
    : undefined;
}

/** Wipe every test user (cascades to duos via FK). */
export async function cleanupUsers(pg: Client): Promise<void> {
  await pg.query(`DELETE FROM users WHERE email LIKE '%@${TEST_EMAIL_DOMAIN}'`);
}

// ── HTTP ────────────────────────────────────────────────────────────────

export interface ApiResult<T = any> {
  status: number;
  body: T;
}

export async function api<T = any>(
  base: string,
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

// ── WebSocket ─────────────────────────────────────────────────────────────

export function wsConnect(url: string, token: string): Socket {
  return io(url, { transports: ['websocket'], forceNew: true, auth: { token } });
}

export function wsAwaitConnect(s: Socket, ms = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('connect timeout')), ms);
    s.once('connect', () => {
      clearTimeout(t);
      resolve();
    });
    s.once('connect_error', (e) => {
      clearTimeout(t);
      reject(e);
    });
  });
}

/** Emit and resolve with {ack} | {exception} | {timeout}. */
export function wsEmit(
  s: Socket,
  event: string,
  body: unknown,
  ms = 4000,
): Promise<{ ack?: any; exception?: any; timeout?: boolean }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: any): void => {
      if (!done) {
        done = true;
        s.off('exception', onExc);
        resolve(v);
      }
    };
    const onExc = (err: any): void => finish({ exception: err });
    s.on('exception', onExc);
    s.emit(event, body, (ack: any) => finish({ ack }));
    setTimeout(() => finish({ timeout: true }), ms);
  });
}

/** Resolve with the next payload of `event`, or null after `ms`. */
export function wsNext(s: Socket, event: string, ms = 3000): Promise<any> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    s.once(event, (data: any) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}
