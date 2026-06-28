/**
 * Injection token for the shared ioredis client instance.
 *
 * Using a string token (rather than the concrete class) keeps the
 * connection a single shared singleton across every feature module
 * and makes it trivial to swap for a mock in unit tests.
 */
export const REDIS_CLIENT = 'REDIS_CLIENT' as const;
