import { registerAs } from '@nestjs/config';

/**
 * Auth configuration registry — JWT session signing parameters and
 * the Google OAuth client id used as the audience when verifying
 * inbound Google ID tokens (google-auth-library OAuth2Client).
 */
export interface AuthConfig {
  readonly jwtSecret: string;
  readonly jwtExpiresIn: string;
  readonly googleClientId: string;
}

export const authConfig = registerAs<AuthConfig>('auth', () => ({
  jwtSecret: process.env.JWT_SECRET ?? 'change_me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? '',
}));
