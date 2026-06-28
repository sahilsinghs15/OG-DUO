import { randomBytes } from 'node:crypto';

import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../redis/redis.constants';
import { User } from '../user/entities/user.entity';
import { AuthTokens, JwtAccessPayload } from './auth.types';

/**
 * Issues and manages the stateless token set: a short-lived signed JWT
 * access token and an opaque long-lived refresh token persisted in Redis.
 *
 * Two Redis keys back every refresh token so it can be resolved from
 * either direction:
 *   - forward  `auth:refresh:<userId>`     → current token (revoke + reuse check)
 *   - reverse  `auth:refresh:lookup:<token>` → userId       (resolve on /refresh)
 *
 * Rotation is single-use: consuming a refresh token deletes both keys,
 * and presenting a token that no longer matches the stored one is
 * treated as theft → the whole session is revoked.
 */
@Injectable()
export class TokenService {
  /** Access-token lifetime in seconds (15 minutes). */
  private static readonly ACCESS_TTL_SECONDS = 15 * 60;
  /** Refresh-token lifetime in seconds (30 days). */
  private static readonly REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
  /** 48 random bytes → exactly 64 base64url characters. */
  private static readonly REFRESH_TOKEN_BYTES = 48;

  constructor(
    private readonly jwtService: JwtService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Mint a fresh access + refresh pair for an authenticated user. */
  async issueTokens(user: User): Promise<AuthTokens> {
    const [accessToken, refreshToken] = await Promise.all([
      this.signAccessToken(user),
      this.issueRefreshToken(user.id),
    ]);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: TokenService.ACCESS_TTL_SECONDS,
    };
  }

  /**
   * Validate and CONSUME a presented refresh token, returning the owning
   * user id. Single-use: the token's keys are deleted so the same token
   * can never be replayed. The caller is expected to immediately issue a
   * new pair (rotation).
   *
   * Reuse detection: if the token resolves to a user but no longer
   * matches that user's current stored token, it was already rotated —
   * we treat this as a stolen-token replay and revoke the whole session.
   */
  async consumeRefreshToken(presented: string): Promise<string> {
    const userId = await this.redis.get(this.lookupKey(presented));
    if (!userId) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const current = await this.redis.get(this.refreshKey(userId));
    if (current !== presented) {
      // The token is known but stale → likely replay of a rotated token.
      // Burn the active session so the attacker can't continue either.
      await this.revokeRefreshToken(userId);
      throw new UnauthorizedException('Refresh token has already been used');
    }

    // Consume: remove both directions atomically.
    await this.redis
      .multi()
      .del(this.refreshKey(userId))
      .del(this.lookupKey(presented))
      .exec();

    return userId;
  }

  /** Invalidate a user's refresh token (logout / global sign-out). */
  async revokeRefreshToken(userId: string): Promise<void> {
    const current = await this.redis.get(this.refreshKey(userId));

    const pipeline = this.redis.multi().del(this.refreshKey(userId));
    if (current) {
      // Also drop the reverse index so the opaque token can't be resolved.
      pipeline.del(this.lookupKey(current));
    }
    await pipeline.exec();
  }

  /**
   * Sign a 15-minute access token. Secret and default expiry are bound
   * once in JwtModule registration, so signing stays a pure call here.
   */
  private signAccessToken(user: User): Promise<string> {
    const payload: JwtAccessPayload = {
      sub: user.id,
      email: user.email,
      name: user.displayName,
    };
    return this.jwtService.signAsync(payload);
  }

  /**
   * Generate a cryptographically secure 64-char refresh token and store
   * both the forward and reverse mappings in Redis with a 30-day TTL.
   * Issuing a new token first revokes any prior one so a user has at
   * most one live refresh token (rotation / single active session).
   */
  private async issueRefreshToken(userId: string): Promise<string> {
    await this.revokeRefreshToken(userId);

    const refreshToken = randomBytes(
      TokenService.REFRESH_TOKEN_BYTES,
    ).toString('base64url');

    await this.redis
      .multi()
      .set(
        this.refreshKey(userId),
        refreshToken,
        'EX',
        TokenService.REFRESH_TTL_SECONDS,
      )
      .set(
        this.lookupKey(refreshToken),
        userId,
        'EX',
        TokenService.REFRESH_TTL_SECONDS,
      )
      .exec();

    return refreshToken;
  }

  /** Forward key: user UUID → current refresh token. */
  private refreshKey(userId: string): string {
    return `auth:refresh:${userId}`;
  }

  /** Reverse key: opaque refresh token → owning user UUID. */
  private lookupKey(refreshToken: string): string {
    return `auth:refresh:lookup:${refreshToken}`;
  }
}
