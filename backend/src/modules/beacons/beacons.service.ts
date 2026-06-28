import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../redis/redis.constants';
import { DuoService } from '../duo/duo.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { DUO_SYNERGY_AWARD } from '../duo/events/synergy.events';
import type { SynergyAwardEvent } from '../duo/events/synergy.events';
import type { BeaconResult } from './beacons.types';

/** IST is a fixed UTC+05:30 offset (no DST). */
const IST_OFFSET_MINUTES = 330;

/**
 * Duo Beacons — interaction-gated pings, capped at 5 per sender→partner
 * per day. The quota lives entirely in Redis (one counter key, no DB
 * rows) and resets at 5:00 AM IST via a precise EXPIREAT.
 *
 * The check-and-increment is a single Lua script, so concurrent sends
 * can never race past the cap (no read-then-write window).
 */
@Injectable()
export class BeaconsService {
  private readonly logger = new Logger(BeaconsService.name);

  /** Strict daily cap per sender→partner. */
  private static readonly MAX_PER_DAY = 5;
  /** Synergy points awarded for a delivered beacon. */
  private static readonly BEACON_POINTS = 5;

  /**
   * Atomic quota gate. Returns the new count (1..MAX) when allowed, or
   * -1 when the cap is already reached. Sets the 5 AM IST expiry on the
   * first increment of the window.
   */
  private static readonly QUOTA_LUA = `
    local current = tonumber(redis.call('GET', KEYS[1]) or '0')
    local max = tonumber(ARGV[1])
    if current >= max then
      return -1
    end
    local n = redis.call('INCR', KEYS[1])
    if n == 1 then
      redis.call('EXPIREAT', KEYS[1], tonumber(ARGV[2]))
    end
    return n
  `;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly duoService: DuoService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Send a beacon from `senderId` to `partnerId`. Validates the bond and
   * the daily quota, then fires the synergy award + realtime push.
   *
   * @throws BadRequestException  when pinging yourself
   * @throws NotFoundException    when the two users are not a Duo
   * @throws HttpException(429)   when the daily cap is reached
   */
  async sendBeacon(senderId: string, partnerId: string): Promise<BeaconResult> {
    if (senderId === partnerId) {
      throw new BadRequestException('Cannot send a beacon to yourself');
    }

    // A beacon only exists within a bond — resolve it (and its duoId).
    const bond = await this.duoService.getBond(senderId, partnerId);
    if (!bond) {
      throw new NotFoundException('No Duo exists with this partner');
    }

    // Atomic anti-spam gate.
    const count = await this.consumeQuota(senderId, partnerId);
    if (count < 0) {
      throw new HttpException(
        `Daily beacon limit (${BeaconsService.MAX_PER_DAY}) reached for this partner`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Trigger the Synergy engine (+5) — DuoService applies it to the bond.
    this.eventEmitter.emit(DUO_SYNERGY_AWARD, {
      duoId: bond.id,
      points: BeaconsService.BEACON_POINTS,
      occurredAt: new Date(),
    } satisfies SynergyAwardEvent);

    // Real-time relay to the partner's devices.
    this.realtimeGateway.emitToUser(partnerId, 'beacon:received', {
      from: senderId,
      duoId: bond.id,
      sentAt: new Date().toISOString(),
    });

    return {
      delivered: true,
      remaining: BeaconsService.MAX_PER_DAY - count,
    };
  }

  /**
   * Atomically increment the sender→partner daily counter. Returns the
   * new count, or -1 if already at the cap.
   */
  private async consumeQuota(
    senderId: string,
    partnerId: string,
  ): Promise<number> {
    const key = `beacon:limit:${senderId}:${partnerId}`;
    const result = (await this.redis.eval(
      BeaconsService.QUOTA_LUA,
      1,
      key,
      BeaconsService.MAX_PER_DAY,
      BeaconsService.nextFiveAmIstEpochSeconds(Date.now()),
    )) as number;
    return Number(result);
  }

  /**
   * Epoch SECONDS of the next 05:00 IST boundary from `nowMs`. IST is a
   * fixed +05:30 offset, so we shift into IST wall-clock, take that
   * day's 05:00, convert back to UTC epoch, and roll to tomorrow if it
   * has already passed.
   */
  private static nextFiveAmIstEpochSeconds(nowMs: number): number {
    const offsetMs = IST_OFFSET_MINUTES * 60_000;
    const istNow = new Date(nowMs + offsetMs); // UTC fields now read as IST wall-clock
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();

    // 05:00 IST on that IST date, expressed as a UTC epoch.
    let targetMs = Date.UTC(year, month, day, 5, 0, 0) - offsetMs;
    if (nowMs >= targetMs) {
      targetMs += 24 * 60 * 60 * 1000; // already past today's 5 AM → tomorrow
    }
    return Math.floor(targetMs / 1000);
  }
}
