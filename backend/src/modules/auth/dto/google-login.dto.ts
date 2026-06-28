import { IsJWT, IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * Payload for POST /v1/auth/google.
 *
 * The global ValidationPipe (whitelist + forbidNonWhitelisted) strips
 * and rejects any field other than `idToken`, so this DTO is the only
 * surface the route will accept.
 */
export class GoogleLoginDto {
  /**
   * The Google-issued ID token obtained client-side (GIS / One Tap).
   * `@IsJWT` rejects obviously malformed values before we spend a
   * verification round-trip on them. The length cap is a cheap guard
   * against oversized-payload abuse.
   */
  @IsString()
  @IsNotEmpty()
  @IsJWT()
  @MaxLength(4096)
  readonly idToken!: string;
}
