import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Duo } from './entities/duo.entity';
import { DuoController } from './duo.controller';
import { DuoService } from './duo.service';
import { SynergyDecayTask } from './tasks/decay.task';

/**
 * Duo scope — pair relationships and active Synergy data structures
 * (time-decayed Synergy Streak score, Duo Beacon daily caps). Listens
 * to `duo.synergy.award` events emitted across Lounge / Audio Orbit
 * interactions and applies them to the bond.
 *
 * Registers the Duo repository and re-exports DuoService so sibling
 * scopes (lounge, leaderboard) can read/award synergy.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Duo])],
  controllers: [DuoController],
  providers: [DuoService, SynergyDecayTask],
  exports: [TypeOrmModule, DuoService],
})
export class DuoModule {}
