import { registerAs } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

/**
 * Explicit database configuration registry.
 *
 * Consumed by:
 *  - AppModule via TypeOrmModule.forRootAsync (runtime connection)
 *  - src/database/data-source.ts (CLI migration tracking)
 *
 * NOTE: `synchronize` is hard-disabled. All schema mutation flows
 * exclusively through versioned migrations to keep the Supabase
 * Postgres container reproducible and safe.
 */
export interface DatabaseConfig {
  readonly host: string;
  readonly port: number;
  readonly username: string;
  readonly password: string;
  readonly database: string;
  readonly poolSize: number;
}

/**
 * Plain synchronous loader. Reused by both the Nest config registry
 * and the standalone CLI DataSource so neither path can drift, and so
 * the CLI gets a concrete `DatabaseConfig` (not a `T | Promise<T>`).
 */
export const loadDatabaseConfig = (): DatabaseConfig => ({
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '54322', 10),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_NAME ?? 'postgres',
  // Conservative pool ceiling — free-tier Postgres caps total
  // connections aggressively; we never want a single instance to
  // exhaust the allocation. Tune upward per horizontal replica.
  poolSize: parseInt(process.env.DB_POOL_SIZE ?? '10', 10),
});

export const databaseConfig = registerAs<DatabaseConfig>(
  'database',
  loadDatabaseConfig,
);

/**
 * Builds the canonical TypeOrmModuleOptions from a resolved config.
 * Shared between the Nest runtime and the standalone CLI DataSource
 * so connection semantics never drift between the two entry points.
 */
export const buildTypeOrmOptions = (
  cfg: DatabaseConfig,
): TypeOrmModuleOptions => ({
  type: 'postgres',
  host: cfg.host,
  port: cfg.port,
  username: cfg.username,
  password: cfg.password,
  database: cfg.database,
  // Glob-loaded compiled artifacts — works for both `ts-node` (dev)
  // and `node dist` (prod) because we resolve relative to this file.
  entities: [__dirname + '/../**/*.entity.{ts,js}'],
  migrations: [__dirname + '/../database/migrations/*.{ts,js}'],
  synchronize: false,
  logging: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  // node-postgres driver pool tuning to protect free-tier limits.
  extra: {
    max: cfg.poolSize,
    // Reap idle clients quickly so we surrender connections back to
    // the shared Supabase pool instead of holding them open.
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  },
});
