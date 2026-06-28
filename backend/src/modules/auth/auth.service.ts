import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { User } from '../user/entities/user.entity';
import { AuthResponse, UserProfile } from './auth.types';
import { GoogleAuthService } from './google-auth.service';
import { TokenService } from './token.service';

/**
 * Orchestrates the auth lifecycle, keeping the controller thin:
 *   - login   → verify Google token, upsert user, issue tokens
 *   - refresh → consume + rotate the refresh token, re-issue both
 *   - logout  → evict the refresh token from Redis
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly googleAuthService: GoogleAuthService,
    private readonly tokenService: TokenService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /** Exchange a Google ID token for our own token set. */
  async loginWithGoogle(idToken: string): Promise<AuthResponse> {
    const user = await this.googleAuthService.verifyAndUpsertUser(idToken);
    return this.buildAuthResponse(user);
  }

  /**
   * Rotate a refresh token: consume the presented one (single-use) and
   * issue a brand-new access + refresh pair. The owning user is loaded
   * fresh so the new access token reflects current profile data.
   */
  async refresh(presentedRefreshToken: string): Promise<AuthResponse> {
    const userId = await this.tokenService.consumeRefreshToken(
      presentedRefreshToken,
    );

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      // Token outlived its user (account deletion) — leave nothing behind.
      await this.tokenService.revokeRefreshToken(userId);
      throw new UnauthorizedException('Account no longer exists');
    }

    return this.buildAuthResponse(user);
  }

  /** Instantly revoke a user's session by evicting its refresh token. */
  async logout(userId: string): Promise<void> {
    await this.tokenService.revokeRefreshToken(userId);
  }

  /** Issue tokens and wrap them with a client-safe profile projection. */
  private async buildAuthResponse(user: User): Promise<AuthResponse> {
    const tokens = await this.tokenService.issueTokens(user);
    return { user: this.toProfile(user), tokens };
  }

  /** Map the persisted entity to a client-safe profile projection. */
  private toProfile(user: User): UserProfile {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    };
  }
}
