import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { BeaconsService } from './beacons.service';
import { SendBeaconDto } from './dto/send-beacon.dto';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { BeaconResult } from './beacons.types';

/**
 * Duo Beacons API (versioned `/v1`, JWT-protected by the global guard).
 * The sender is taken from the verified access token via `@CurrentUser`,
 * never the request body — Fastify-native, no `@Req`/`@Res`.
 *
 *   POST /v1/beacons/send  — ping a bonded partner (max 5/day)
 */
@Controller({ path: 'beacons', version: '1' })
export class BeaconsController {
  constructor(private readonly beaconsService: BeaconsService) {}

  @Post('send')
  @HttpCode(HttpStatus.OK)
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SendBeaconDto,
  ): Promise<BeaconResult> {
    return this.beaconsService.sendBeacon(user.id, dto.partnerId);
  }
}
