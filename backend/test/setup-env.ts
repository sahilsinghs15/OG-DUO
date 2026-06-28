import { config } from 'dotenv';
import { resolve } from 'node:path';

// Jest runs with cwd = backend/. Load the dev env so both the app under
// test (ConfigModule) and the test helpers (JWT secret, DB/Redis creds)
// share the exact same configuration.
config({ path: resolve(process.cwd(), '.env.development') });
