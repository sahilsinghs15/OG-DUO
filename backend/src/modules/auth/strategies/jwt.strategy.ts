import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy, StrategyOptionsWithoutRequest } from 'passport-jwt';

import { AuthConfig } from '../../../config/auth.config';
import { AuthenticatedUser, JwtAccessPayload } from '../auth.types';

/**
 * Passport JWT strategy.
 *
 * Adapter-agnostic: `ExtractJwt.fromAuthHeaderAsBearerToken()` reads the
 * standard `Authorization: Bearer <token>` header off the request object
 * that @nestjs/passport hands it — which under Fastify is the native
 * FastifyRequest. No Express request/response types are referenced.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    const auth = configService.getOrThrow<AuthConfig>('auth');

    const options: StrategyOptionsWithoutRequest = {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: auth.jwtSecret,
    };
    super(options);
  }

  /**
   * Runs only after the signature + expiry have already been verified.
   * Whatever we return becomes `request.user`. We project the raw claims
   * into our typed principal — no database round-trip, keeping the
   * access token truly stateless.
   */
  validate(payload: JwtAccessPayload): AuthenticatedUser {
    if (!payload?.sub) {
      throw new UnauthorizedException('Invalid token payload');
    }
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
    };
  }
}
