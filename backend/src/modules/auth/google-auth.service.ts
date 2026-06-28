import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Certificates,
  LoginTicket,
  OAuth2Client,
  TokenPayload,
} from 'google-auth-library';
import { Redis } from 'ioredis';
import { QueryFailedError, Repository } from 'typeorm';

import { AuthConfig } from '../../config/auth.config';
import { REDIS_CLIENT } from '../../redis/redis.constants';
import { User } from '../user/entities/user.entity';

/** Google's accepted token issuers. */
const GOOGLE_ISSUERS = [
  'https://accounts.google.com',
  'accounts.google.com',
] as const;

/** Postgres unique-violation SQLSTATE — used to resolve insert races. */
const PG_UNIQUE_VIOLATION = '23505';

/**
 * Verifies client-side Google ID tokens and resolves them to a local
 * user via a strict find-or-create against the unique `googleSub`.
 *
 * Google's federated signing certificates are cached in Redis so that
 * repeated logins reuse the cached JWK set instead of hitting Google's
 * certs endpoint on every request.
 */
@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);
  private readonly oauthClient: OAuth2Client;
  private readonly googleClientId: string;

  /** Redis key holding the cached Google federated signing certs. */
  private static readonly CERTS_CACHE_KEY = 'auth:google:federated-certs';
  /** Fallback cert TTL when no cache-control max-age is advertised. */
  private static readonly CERTS_FALLBACK_TTL_SECONDS = 3600;

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {
    const auth = this.configService.getOrThrow<AuthConfig>('auth');
    this.googleClientId = auth.googleClientId;
    // The client id doubles as the required token audience.
    this.oauthClient = new OAuth2Client(this.googleClientId);
  }

  /**
   * Entry point: verify a Google ID token and return the persisted
   * local user, creating the profile on first sight.
   */
  async verifyAndUpsertUser(idToken: string): Promise<User> {
    const payload = await this.verifyIdToken(idToken);
    return this.findOrCreate(payload);
  }

  /**
   * Verify the ID-token signature against Redis-cached Google certs,
   * enforcing audience (our client id) and issuer.
   */
  private async verifyIdToken(idToken: string): Promise<TokenPayload> {
    const certs = await this.getCachedFederatedCerts();

    let ticket: LoginTicket;
    try {
      ticket = await this.oauthClient.verifySignedJwtWithCertsAsync(
        idToken,
        certs,
        this.googleClientId,
        [...GOOGLE_ISSUERS],
      );
    } catch (error) {
      // Signature mismatch, expired, wrong audience, etc. — never leak
      // the underlying reason to the caller.
      this.logger.warn(
        `Google ID token rejected: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      throw new UnauthorizedException('Invalid Google ID token');
    }

    const payload = ticket.getPayload();
    if (!payload?.sub) {
      throw new UnauthorizedException('Malformed Google ID token');
    }
    // Reject accounts whose email Google has not verified.
    if (payload.email && payload.email_verified === false) {
      throw new UnauthorizedException('Google account email is not verified');
    }

    return payload;
  }

  /**
   * Read Google's federated signing certs from Redis, fetching and
   * caching them on a miss. The TTL honours Google's advertised
   * cache-control max-age, capped by a safe fallback so a stale set is
   * never served beyond a sensible window.
   */
  private async getCachedFederatedCerts(): Promise<Certificates> {
    const cached = await this.redis.get(GoogleAuthService.CERTS_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached) as Certificates;
    }

    const response = await this.oauthClient.getFederatedSignonCertsAsync();
    const ttlSeconds = this.resolveCertTtlSeconds(response.res?.headers);

    await this.redis.set(
      GoogleAuthService.CERTS_CACHE_KEY,
      JSON.stringify(response.certs),
      'EX',
      ttlSeconds,
    );

    return response.certs;
  }

  /** Parse `max-age` from a cache-control header, with a safe fallback. */
  private resolveCertTtlSeconds(headers: unknown): number {
    const fallback = GoogleAuthService.CERTS_FALLBACK_TTL_SECONDS;
    if (!headers || typeof headers !== 'object') {
      return fallback;
    }

    const record = headers as Record<string, unknown>;
    const cacheControl = record['cache-control'] ?? record['Cache-Control'];
    if (typeof cacheControl !== 'string') {
      return fallback;
    }

    const match = /max-age=(\d+)/i.exec(cacheControl);
    if (!match) {
      return fallback;
    }

    const maxAge = parseInt(match[1], 10);
    // Never cache longer than the fallback ceiling, never less than 60s.
    return Math.min(Math.max(maxAge, 60), fallback);
  }

  /**
   * Strict find-or-create keyed on the immutable Google subject claim.
   * Handles the concurrent first-login race by catching the unique
   * violation and re-reading the now-existing row.
   */
  private async findOrCreate(payload: TokenPayload): Promise<User> {
    const googleSub = payload.sub;

    const existing = await this.userRepository.findOne({
      where: { googleSub },
    });
    if (existing) {
      return existing;
    }

    const candidate = this.userRepository.create({
      googleSub,
      email: payload.email ?? '',
      displayName: payload.name ?? payload.email ?? 'OG Duo User',
      avatarUrl: payload.picture ?? null,
    });

    try {
      return await this.userRepository.save(candidate);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string })?.code === PG_UNIQUE_VIOLATION
      ) {
        // Another concurrent request won the insert — return its row.
        const raced = await this.userRepository.findOne({
          where: { googleSub },
        });
        if (raced) {
          return raced;
        }
      }
      this.logger.error(
        `Failed to persist user for googleSub=${googleSub}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new InternalServerErrorException('Could not provision user');
    }
  }
}
