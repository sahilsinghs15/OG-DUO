import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Query,
} from '@nestjs/common';

import { LeaderboardService } from './leaderboard.service';
import type { LeaderboardEntry } from './leaderboard.types';

/**
 * Aggregated Duo leaderboard reads (versioned `/v1`, JWT-protected).
 * Ranks are pulled live from the Redis sorted-sets.
 *
 *   GET /v1/leaderboard/daily?limit=100
 *   GET /v1/leaderboard/weekly?limit=100
 */
@Controller({ path: 'leaderboard', version: '1' })
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get('daily')
  daily(
    @Query('limit', new DefaultValuePipe(100), ParseIntPipe) limit: number,
  ): Promise<LeaderboardEntry[]> {
    return this.leaderboardService.getDailyTop(limit);
  }

  @Get('weekly')
  weekly(
    @Query('limit', new DefaultValuePipe(100), ParseIntPipe) limit: number,
  ): Promise<LeaderboardEntry[]> {
    return this.leaderboardService.getWeeklyTop(limit);
  }
}
