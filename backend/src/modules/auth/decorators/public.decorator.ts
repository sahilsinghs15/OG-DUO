import { CustomDecorator, SetMetadata } from '@nestjs/common';

/** Metadata key marking a route as exempt from the global JWT guard. */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route (or whole controller) as publicly accessible, so the
 * globally-registered JwtAuthGuard skips authentication for it.
 * Applied to the Google login route, which must be reachable unauthed.
 */
export const Public = (): CustomDecorator<string> =>
  SetMetadata(IS_PUBLIC_KEY, true);
