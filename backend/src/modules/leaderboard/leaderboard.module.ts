import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DuoModule } from '../duo/duo.module';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardLog } from './entities/leaderboard-log.entity';
import { LeaderboardSnapshot } from './entities/leaderboard-snapshot.entity';

/**
 * Leaderboard scope — high-performance Daily/Weekly pair ranks held in
 * Redis sorted-sets. A 5:00 AM IST flush snapshots the top 100 pairs
 * into `leaderboard_snapshots` and wipes raw intra-day logs.
 *
 *  - Owns the snapshot + raw-log repositories.
 *  - DuoModule re-exports the Duo repo for resolving member names.
 *  - Redis client is global; ScheduleModule is registered in AppModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([LeaderboardSnapshot, LeaderboardLog]),
    DuoModule,
  ],
  controllers: [LeaderboardController],
  providers: [LeaderboardService],
  exports: [LeaderboardService],
})
export class LeaderboardModule {}
