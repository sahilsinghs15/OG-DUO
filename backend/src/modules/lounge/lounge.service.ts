import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../redis/redis.constants';
import { DuoService } from '../duo/duo.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { DUO_SYNERGY_AWARD } from '../duo/events/synergy.events';
import { LOUNGE_SYNC } from '../realtime/realtime.events';
import type { SynergyAwardEvent } from '../duo/events/synergy.events';
import type { LoungeSyncEvent } from '../realtime/realtime.events';
import type { LoungeSession } from './lounge.types';

/**
 * YouTube Lounge co-watching engine.
 *
 * Holds the live session state in Redis (ephemeral) and drives the first
 * Synergy trigger: every block of continuous co-watching crosses a
 * milestone that emits `duo.synergy.award`.
 *
 * Accumulation runs in a single Lua script so two members syncing the
 * same session can never double-count wall-clock time or re-award a
 * milestone — the read-modify-write is atomic on the Redis server.
 */
@Injectable()
export class LoungeService {
  private readonly logger = new Logger(LoungeService.name);

  /** A synergy milestone every N seconds of continuous co-watching. */
  private static readonly MILESTONE_SECONDS = 300; // 5 minutes
  /** Points granted per milestone reached. */
  private static readonly POINTS_PER_MILESTONE = 10;
  /** Cap per-sync accrual so a reconnect gap can't inflate watch time. */
  private static readonly MAX_SYNC_GAP_SECONDS = 60;
  /** Session lifetime in Redis (auto-expire idle sessions). */
  private static readonly SESSION_TTL_SECONDS = 6 * 60 * 60;

  /**
   * Atomic accumulator. Accrues elapsed time only when the PREVIOUS
   * state was 'play', caps the per-sync delta, advances the milestone
   * counter, and refreshes the TTL. Returns [watchSeconds, newMilestones].
   */
  private static readonly ACCRUE_LUA = `
    local key = KEYS[1]
    local now = tonumber(ARGV[1])
    local newState = ARGV[2]
    local pos = ARGV[3]
    local maxGap = tonumber(ARGV[4])
    local milestoneSec = tonumber(ARGV[5])
    local ttl = tonumber(ARGV[6])

    local prevState = redis.call('HGET', key, 'state')
    local lastSyncAt = tonumber(redis.call('HGET', key, 'lastSyncAt'))
    local watch = tonumber(redis.call('HGET', key, 'watchSeconds')) or 0
    local awarded = tonumber(redis.call('HGET', key, 'milestonesAwarded')) or 0

    if lastSyncAt ~= nil and prevState == 'play' then
      local delta = (now - lastSyncAt) / 1000
      if delta < 0 then delta = 0 end
      if delta > maxGap then delta = maxGap end
      watch = watch + delta
    end

    local total = math.floor(watch / milestoneSec)
    local newMilestones = total - awarded
    if newMilestones < 0 then newMilestones = 0 end
    awarded = awarded + newMilestones

    redis.call('HSET', key, 'state', newState, 'positionSeconds', pos,
      'lastSyncAt', now, 'watchSeconds', watch, 'milestonesAwarded', awarded)
    redis.call('EXPIRE', key, ttl)

    return { tostring(watch), tostring(newMilestones) }
  `;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly eventEmitter: EventEmitter2,
    private readonly duoService: DuoService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  // ── realtime hook ──────────────────────────────────────────────────

  /**
   * Consume player-sync events published by the gateway and feed them
   * through the continuous-watch accumulator, awarding synergy whenever
   * a new milestone is crossed.
   */
  @OnEvent(LOUNGE_SYNC)
  async handleSync(event: LoungeSyncEvent): Promise<void> {
    try {
      const [watchSeconds, newMilestones] = await this.accrue(
        event.duoId,
        event.state,
        event.positionSeconds,
        event.at,
      );

      if (newMilestones <= 0) {
        return;
      }

      const points = newMilestones * LoungeService.POINTS_PER_MILESTONE;

      // Trigger the Synergy engine (DuoService applies the points).
      this.eventEmitter.emit(DUO_SYNERGY_AWARD, {
        duoId: event.duoId,
        points,
        occurredAt: new Date(event.at),
      } satisfies SynergyAwardEvent);

      // Let the room know a milestone landed.
      this.realtimeGateway.emitToDuo(event.duoId, 'lounge:milestone', {
        watchSeconds: Math.floor(watchSeconds),
        pointsAwarded: points,
      });

      this.logger.log(
        `Synergy milestone duo=${event.duoId} +${points} (watch=${Math.floor(
          watchSeconds,
        )}s)`,
      );
    } catch (error) {
      this.logger.error(
        `Lounge sync handling failed for duo=${event.duoId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  // ── session management (controller-facing) ─────────────────────────

  /** Start/replace a co-watch session for a video (members only). */
  async startSession(
    userId: string,
    duoId: string,
    videoId: string,
  ): Promise<LoungeSession> {
    await this.duoService.getDuoSpace(userId, duoId); // membership check (throws)

    const key = this.sessionKey(duoId);
    await this.redis
      .multi()
      .del(key)
      .hset(key, {
        videoId,
        state: 'idle',
        positionSeconds: 0,
        watchSeconds: 0,
        milestonesAwarded: 0,
      })
      .expire(key, LoungeService.SESSION_TTL_SECONDS)
      .exec();

    return (await this.getSession(userId, duoId))!;
  }

  /** Read the current session (members only); null if none active. */
  async getSession(
    userId: string,
    duoId: string,
  ): Promise<LoungeSession | null> {
    await this.duoService.getDuoSpace(userId, duoId); // membership check

    const raw = await this.redis.hgetall(this.sessionKey(duoId));
    if (!raw || Object.keys(raw).length === 0) {
      return null;
    }
    return {
      duoId,
      videoId: raw.videoId ?? null,
      state: (raw.state as LoungeSession['state']) ?? 'idle',
      positionSeconds: Number(raw.positionSeconds ?? 0),
      watchSeconds: Number(raw.watchSeconds ?? 0),
      milestonesAwarded: Number(raw.milestonesAwarded ?? 0),
      lastSyncAt: raw.lastSyncAt ? Number(raw.lastSyncAt) : null,
    };
  }

  /** End and discard a co-watch session (members only). */
  async endSession(userId: string, duoId: string): Promise<void> {
    await this.duoService.getDuoSpace(userId, duoId); // membership check
    await this.redis.del(this.sessionKey(duoId));
  }

  // ── helpers ────────────────────────────────────────────────────────

  private async accrue(
    duoId: string,
    state: string,
    positionSeconds: number,
    at: number,
  ): Promise<[number, number]> {
    const result = (await this.redis.eval(
      LoungeService.ACCRUE_LUA,
      1,
      this.sessionKey(duoId),
      at,
      state,
      positionSeconds,
      LoungeService.MAX_SYNC_GAP_SECONDS,
      LoungeService.MILESTONE_SECONDS,
      LoungeService.SESSION_TTL_SECONDS,
    )) as [string, string];

    return [Number(result[0]), Number(result[1])];
  }

  private sessionKey(duoId: string): string {
    return `lounge:session:${duoId}`;
  }
}
