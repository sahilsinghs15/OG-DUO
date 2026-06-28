import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';

import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { GoogleLoginDto } from './dto/google-login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
// Type-only import: these interfaces appear in decorated signatures, which
// `isolatedModules` + `emitDecoratorMetadata` require to be erased at emit.
import type {
  AuthenticatedUser,
  AuthResponse,
  LogoutResponse,
} from './auth.types';

/**
 * Auth route engine. Versioned via URI (`/v1`), so routes resolve under
 * `/v1/auth/...`. Bodies are validated by the global ValidationPipe
 * against typed DTOs; no `@Req()`/`@Res()` is used — Fastify-clean.
 *
 * Routes:
 *   POST /v1/auth/google   (public)    — login / signup via Google token
 *   POST /v1/auth/refresh  (public)    — rotate the token pair
 *   POST /v1/auth/logout   (protected) — revoke the session
 *   GET  /v1/auth/me       (protected) — current principal
 */
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Exchange a Google ID token for our own stateless token set.
   * Public (pre-authentication) by design. Returns 200 rather than 201
   * since it is an idempotent token exchange, not a resource creation.
   */
  @Public()
  @Post('google')
  @HttpCode(HttpStatus.OK)
  googleLogin(@Body() dto: GoogleLoginDto): Promise<AuthResponse> {
    return this.authService.loginWithGoogle(dto.idToken);
  }

  /**
   * Rotate the token pair using a valid refresh token. Public, because
   * the access token is (by design) expired by the time a client needs
   * to refresh — the refresh token itself is the credential. Single-use:
   * the presented token is consumed and a new pair returned.
   */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: RefreshTokenDto): Promise<AuthResponse> {
    return this.authService.refresh(dto.refreshToken);
  }

  /**
   * Revoke the current session by evicting its refresh token from Redis.
   * Protected: the bearer access token identifies whose session to drop.
   */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<LogoutResponse> {
    await this.authService.logout(user.id);
    return { success: true };
  }

  /**
   * Returns the principal resolved from the bearer access token.
   * Protected by the global JwtAuthGuard, useful as a session-bootstrap
   * / token-sanity endpoint for the client.
   */
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }
}
