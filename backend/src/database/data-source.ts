import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { DataSource, DataSourceOptions } from 'typeorm';

import {
  loadDatabaseConfig,
  buildTypeOrmOptions,
} from '../config/database.config';

/**
 * Standalone TypeORM DataSource for CLI migration tooling.
 *
 *   npx typeorm-ts-node-commonjs migration:generate src/database/migrations/<Name> -d src/database/data-source.ts
 *   npx typeorm-ts-node-commonjs migration:run     -d src/database/data-source.ts
 *   npx typeorm-ts-node-commonjs migration:revert  -d src/database/data-source.ts
 *
 * This file intentionally has zero Nest runtime dependencies — the
 * TypeORM CLI imports it directly. It reuses the exact same option
 * builder as the app so the migration connection can never diverge
 * from the runtime connection. Schema patches push cleanly into the
 * Supabase Postgres container with no code mutation required.
 */

// The CLI runs outside Nest, so load the env file ourselves.
loadEnv({ path: '.env.development' });

// Resolve the typed database config exactly as Nest would at runtime.
const cfg = loadDatabaseConfig();

const options = buildTypeOrmOptions(cfg) as DataSourceOptions;

// Exactly ONE DataSource export — the TypeORM CLI rejects a file that
// exports more than one (named + default would count as two).
export const AppDataSource = new DataSource(options);
