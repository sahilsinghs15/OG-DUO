import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AudioOrbitService } from './audio-orbit.service';
import { StartOrbitDto } from './dto/start-orbit.dto';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { OrbitSession } from './audio-orbit.types';

/**
 * Audio Orbit cross-listening API (versioned `/v1`, JWT-protected).
 * Live playback heartbeats flow over WebSockets (`orbit:heartbeat`),
 * not these REST routes.
 *
 *   POST /v1/audio-orbit/session          — set the active track
 *   GET  /v1/audio-orbit/:duoId/session   — read the active session
 */
@Controller({ path: 'audio-orbit', version: '1' })
export class AudioOrbitController {
  constructor(private readonly audioOrbitService: AudioOrbitService) {}

  @Post('session')
  startSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartOrbitDto,
  ): Promise<OrbitSession> {
    return this.audioOrbitService.startSession(user.id, dto.duoId, dto.trackUrl);
  }

  @Get(':duoId/session')
  async getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('duoId', ParseUUIDPipe) duoId: string,
  ): Promise<OrbitSession> {
    const session = await this.audioOrbitService.getSession(user.id, duoId);
    if (!session) {
      throw new NotFoundException('No active audio-orbit session');
    }
    return session;
  }
}
