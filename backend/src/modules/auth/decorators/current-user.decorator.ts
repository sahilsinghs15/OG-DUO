import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import { FastifyRequest } from 'fastify';

import { AuthenticatedUser } from '../auth.types';

/**
 * Extracts the authenticated principal that JwtStrategy attached to the
 * request. Uses the Fastify-native request type via Nest's HTTP
 * abstraction — no `@Req()`/Express coupling.
 *
 *   handler(@CurrentUser() user: AuthenticatedUser) { ... }
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx
      .switchToHttp()
      .getRequest<FastifyRequest & { user: AuthenticatedUser }>();
    return request.user;
  },
);
