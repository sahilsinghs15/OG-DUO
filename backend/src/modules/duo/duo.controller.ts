import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CreateBondDto } from './dto/create-bond.dto';
import { DuoService } from './duo.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DuoSpace } from './duo.types';

/**
 * Duo Core Spaces API (versioned under `/v1`). Every route is protected
 * by the global JwtAuthGuard — the acting user comes from the verified
 * access token via `@CurrentUser()`, never from the request body.
 *
 *   POST /v1/duos/bond  — initialize (or fetch) a bond with a partner
 *   GET  /v1/duos       — list the caller's active Duo spaces
 *   GET  /v1/duos/:id   — fetch one space the caller is a member of
 */
@Controller({ path: 'duos', version: '1' })
export class DuoController {
  constructor(private readonly duoService: DuoService) {}

  @Post('bond')
  @HttpCode(HttpStatus.CREATED)
  createBond(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateBondDto,
  ): Promise<DuoSpace> {
    return this.duoService.createBond(user.id, dto.partnerId);
  }

  @Get()
  getMySpaces(@CurrentUser() user: AuthenticatedUser): Promise<DuoSpace[]> {
    return this.duoService.getActiveDuos(user.id);
  }

  @Get(':id')
  getSpace(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<DuoSpace> {
    return this.duoService.getDuoSpace(user.id, id);
  }
}
