import { IsString, Length, Matches } from 'class-validator';

/**
 * Payload for POST /v1/auth/refresh.
 *
 * The refresh token is the opaque 64-char base64url string previously
 * issued by TokenService. We pin the exact length and alphabet so
 * malformed values are rejected by the global ValidationPipe before any
 * Redis round-trip.
 */
export class RefreshTokenDto {
  @IsString()
  @Length(64, 64)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message: 'refreshToken must be a base64url string',
  })
  readonly refreshToken!: string;
}
