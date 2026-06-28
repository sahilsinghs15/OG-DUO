/**
 * Shared, strongly-typed contracts for the auth domain. Keeping these
 * in one place stops the access-token payload shape from drifting
 * between the signer (TokenService) and the verifier (JwtStrategy).
 */

/** Claims embedded in our own stateless access token (NOT Google's). */
export interface JwtAccessPayload {
  /** Subject — the user's internal UUID. */
  readonly sub: string;
  readonly email: string;
  readonly name: string;
}

/** The principal attached to the request after a successful JWT validation. */
export interface AuthenticatedUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

/** The stateless token set returned to the client on login/refresh. */
export interface AuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly tokenType: 'Bearer';
  /** Access-token lifetime in seconds (15 minutes). */
  readonly expiresIn: number;
}

/** Public, client-safe projection of a user profile. */
export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

/** Envelope returned by POST /v1/auth/google and /v1/auth/refresh. */
export interface AuthResponse {
  readonly user: UserProfile;
  readonly tokens: AuthTokens;
}

/** Result of POST /v1/auth/logout. */
export interface LogoutResponse {
  readonly success: true;
}
