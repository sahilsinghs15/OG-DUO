import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';

import { AuthSocket } from '../ws.types';

/**
 * Defense-in-depth guard for message handlers: the connection is already
 * authenticated in `handleConnection`, but this ensures a principal is
 * present before any `@SubscribeMessage` handler runs.
 */
@Injectable()
export class WsAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const client = context.switchToWs().getClient<AuthSocket>();
    if (!client.data?.user) {
      throw new WsException('Unauthorized');
    }
    return true;
  }
}
