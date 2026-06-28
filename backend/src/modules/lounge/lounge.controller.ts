import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { StartSessionDto } from './dto/start-session.dto';
import { LoungeService } from './lounge.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { LoungeSession } from './lounge.types';

/**
 * YouTube Lounge co-watching session API (versioned `/v1`). All routes
 * are protected by the global JWT guard and membership-checked inside
 * the service (403 for non-members). Live player sync itself flows over
 * WebSockets (`lounge:sync`), not these REST routes.
 *
 *   PUT    /v1/lounge/:duoId/session  — start/replace the co-watch
 *   GET    /v1/lounge/:duoId/session  — read the active session
 *   DELETE /v1/lounge/:duoId/session  — end the co-watch
 */
@Controller({ path: 'lounge', version: '1' })
export class LoungeController {
  constructor(private readonly loungeService: LoungeService) {}

  @Put(':duoId/session')
  startSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('duoId', ParseUUIDPipe) duoId: string,
    @Body() dto: StartSessionDto,
  ): Promise<LoungeSession> {
    return this.loungeService.startSession(user.id, duoId, dto.videoId);
  }

  @Get(':duoId/session')
  async getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('duoId', ParseUUIDPipe) duoId: string,
  ): Promise<LoungeSession> {
    const session = await this.loungeService.getSession(user.id, duoId);
    if (!session) {
      throw new NotFoundException('No active lounge session');
    }
    return session;
  }

  @Delete(':duoId/session')
  @HttpCode(HttpStatus.NO_CONTENT)
  endSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('duoId', ParseUUIDPipe) duoId: string,
  ): Promise<void> {
    return this.loungeService.endSession(user.id, duoId);
  }
}
