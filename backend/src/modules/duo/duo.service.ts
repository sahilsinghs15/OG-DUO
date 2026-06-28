import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';

import { Duo } from './entities/duo.entity';
import { DuoPartner, DuoSpace } from './duo.types';
import { DUO_SYNERGY_AWARD } from './events/synergy.events';
// Type-only: appears in an @OnEvent-decorated signature (metadata erase).
import type { SynergyAwardEvent } from './events/synergy.events';

/** Postgres SQLSTATEs we resolve explicitly. */
const PG_UNIQUE_VIOLATION = '23505';
const PG_FK_VIOLATION = '23503';

/** Streak window boundaries, in hours. */
const STREAK_CONTINUE_HOURS = 24; // next-day interaction continues the streak
const STREAK_RESET_HOURS = 48; // a fully missed day restarts it

/**
 * Core relationship logic for Duos: bond initialization, active-space
 * fetching, and the Synergy point pipeline.
 */
@Injectable()
export class DuoService {
  private readonly logger = new Logger(DuoService.name);

  constructor(
    @InjectRepository(Duo)
    private readonly duoRepository: Repository<Duo>,
  ) {}

  /**
   * Initialize (or return the existing) bond between the initiator and a
   * partner. The two ids are sorted into canonical order so the row
   * always satisfies the DB `CHECK ("userOneId" < "userTwoId")`, and
   * creation is idempotent — re-bonding returns the existing space.
   */
  async createBond(initiatorId: string, partnerId: string): Promise<DuoSpace> {
    if (initiatorId === partnerId) {
      throw new BadRequestException('Cannot form a Duo with yourself');
    }

    const [userOneId, userTwoId] = DuoService.canonicalPair(
      initiatorId,
      partnerId,
    );

    // Fast path: bond already exists.
    const existing = await this.findPair(userOneId, userTwoId);
    if (existing) {
      return this.toSpace(existing, initiatorId);
    }

    try {
      const created = await this.duoRepository.save(
        this.duoRepository.create({ userOneId, userTwoId }),
      );
      // Reload with members so we can project the partner.
      const withMembers = await this.findById(created.id);
      return this.toSpace(withMembers ?? created, initiatorId);
    } catch (error) {
      const code = DuoService.sqlState(error);
      if (code === PG_UNIQUE_VIOLATION) {
        // Concurrent create won the race — return the now-existing bond.
        const raced = await this.findPair(userOneId, userTwoId);
        if (raced) {
          return this.toSpace(raced, initiatorId);
        }
      }
      if (code === PG_FK_VIOLATION) {
        throw new NotFoundException('Partner user does not exist');
      }
      throw error;
    }
  }

  /** All active Duo spaces the user belongs to, richest synergy first. */
  async getActiveDuos(userId: string): Promise<DuoSpace[]> {
    const duos = await this.duoRepository.find({
      where: [{ userOneId: userId }, { userTwoId: userId }],
      relations: { userOne: true, userTwo: true },
      order: { synergyScore: 'DESC' },
    });
    return duos.map((duo) => this.toSpace(duo, userId));
  }

  /**
   * Resolve the bond between two users (order-independent), or null if
   * they are not a Duo. Used by interaction features (e.g. beacons) that
   * need the duoId for synergy awards.
   */
  getBond(userAId: string, userBId: string): Promise<Duo | null> {
    const [userOneId, userTwoId] = DuoService.canonicalPair(userAId, userBId);
    return this.findPair(userOneId, userTwoId);
  }

  /** A single Duo space — only accessible to its two members. */
  async getDuoSpace(userId: string, duoId: string): Promise<DuoSpace> {
    const duo = await this.findById(duoId);
    if (!duo) {
      throw new NotFoundException('Duo not found');
    }
    if (duo.userOneId !== userId && duo.userTwoId !== userId) {
      throw new ForbiddenException('You are not a member of this Duo');
    }
    return this.toSpace(duo, userId);
  }

  /**
   * Event sink for Synergy point calculations. Upstream interaction
   * sources emit `DUO_SYNERGY_AWARD`; this applies the delta to the bond.
   * Errors are swallowed (logged) so a bad event never crashes the bus.
   */
  @OnEvent(DUO_SYNERGY_AWARD)
  async handleSynergyAward(event: SynergyAwardEvent): Promise<void> {
    try {
      await this.applySynergyPoints(
        event.duoId,
        event.points,
        event.occurredAt ?? new Date(),
      );
    } catch (error) {
      this.logger.error(
        `Failed to apply synergy for duo=${event.duoId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Apply a synergy delta atomically: increment the score, advance or
   * reset the streak based on the gap since the last interaction, and
   * stamp the interaction time. A pessimistic row lock serializes
   * concurrent interactions on the same Duo so counters never race.
   */
  async applySynergyPoints(
    duoId: string,
    points: number,
    at: Date,
  ): Promise<void> {
    await this.duoRepository.manager.transaction(async (manager) => {
      const duo = await manager.findOne(Duo, {
        where: { id: duoId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!duo) {
        this.logger.warn(`Synergy award for unknown duo=${duoId} ignored`);
        return;
      }

      duo.synergyScore += points;
      duo.streakCount = DuoService.nextStreak(
        duo.streakCount,
        duo.lastInteractionTimestamp,
        at,
      );
      duo.lastInteractionTimestamp = at;
      await manager.save(duo);
    });
  }

  // ── helpers ────────────────────────────────────────────────────────

  /** Sort two user ids into the DB's canonical (smaller-first) order. */
  private static canonicalPair(a: string, b: string): [string, string] {
    // Postgres `uuid` compares by byte value and stores lowercase; the
    // canonical lowercase string compares identically, so lowercase +
    // lexical sort matches the DB CHECK exactly.
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x < y ? [x, y] : [y, x];
  }

  /** Streak transition rule based on hours elapsed since last interaction. */
  private static nextStreak(
    current: number,
    last: Date,
    now: Date,
  ): number {
    const hours = (now.getTime() - last.getTime()) / 3_600_000;
    if (hours >= STREAK_RESET_HOURS) {
      return 1; // missed a full day → restart the streak
    }
    if (hours >= STREAK_CONTINUE_HOURS) {
      return current + 1; // next-day interaction → continue
    }
    return current === 0 ? 1 : current; // same window → unchanged (first → 1)
  }

  private findPair(
    userOneId: string,
    userTwoId: string,
  ): Promise<Duo | null> {
    return this.duoRepository.findOne({
      where: { userOneId, userTwoId },
      relations: { userOne: true, userTwo: true },
    });
  }

  private findById(duoId: string): Promise<Duo | null> {
    return this.duoRepository.findOne({
      where: { id: duoId },
      relations: { userOne: true, userTwo: true },
    });
  }

  /** Project a Duo from one member's perspective (resolve the partner). */
  private toSpace(duo: Duo, viewerId: string): DuoSpace {
    const partnerUser =
      duo.userOneId === viewerId ? duo.userTwo : duo.userOne;

    const partner: DuoPartner | null = partnerUser
      ? {
          id: partnerUser.id,
          email: partnerUser.email,
          displayName: partnerUser.displayName,
          avatarUrl: partnerUser.avatarUrl,
        }
      : null;

    return {
      id: duo.id,
      partner,
      synergyScore: duo.synergyScore,
      streakCount: duo.streakCount,
      lastInteractionTimestamp: duo.lastInteractionTimestamp,
    };
  }

  private static sqlState(error: unknown): string | undefined {
    if (error instanceof QueryFailedError) {
      return (error.driverError as { code?: string })?.code;
    }
    return undefined;
  }
}
