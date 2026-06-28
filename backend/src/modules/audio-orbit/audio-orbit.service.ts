import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../redis/redis.constants';
import { DuoService } from '../duo/duo.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { DUO_SYNERGY_AWARD } from '../duo/events/synergy.events';
import { ORBIT_HEARTBEAT } from '../realtime/realtime.events';
import type { SynergyAwardEvent } from '../duo/events/synergy.events';
import type { OrbitHeartbeatEvent } from '../realtime/realtime.events';
import type {
  MusicPlatform,
  OrbitSession,
  ResolvedTrack,
} from './audio-orbit.types';

/** Odesli public endpoint (no key required for low volume). */
const ODESLI_ENDPOINT = 'https://api.song.link/v1-alpha.1/links';

/**
 * Audio Orbit — cross-platform music co-listening.
 *
 * Registers a Duo's active track, resolves its Spotify/Apple/YouTube
 * equivalents via Odesli (cached in Redis to respect their rate limit),
 * and broadcasts the resolved links to the partner so they can deep-link
 * into THEIR platform. No raw audio is ever proxied.
 */
@Injectable()
export class AudioOrbitService {
  private readonly logger = new Logger(AudioOrbitService.name);

  /** Resolved-track cache TTL (links are immutable → cache long). */
  private static readonly ODESLI_CACHE_TTL = 7 * 24 * 60 * 60;
  /** Live session TTL. */
  private static readonly SESSION_TTL = 6 * 60 * 60;
  /** Outbound Odesli timeout. */
  private static readonly ODESLI_TIMEOUT_MS = 4000;

  /** Award synergy every N seconds of continuous co-listening. */
  private static readonly MILESTONE_SECONDS = 300; // 5 minutes
  /** Points granted per co-listening milestone. */
  private static readonly POINTS_PER_MILESTONE = 10;
  /** Cap accrual per heartbeat so a gap can't inflate listen time. */
  private static readonly MAX_BEAT_GAP_SECONDS = 30;

  /**
   * Atomic listen-time accumulator. Accrues elapsed time only while the
   * previous heartbeat was playing, caps the per-beat delta, advances the
   * milestone counter, and refreshes TTL. Returns [listenSeconds, newMilestones].
   */
  private static readonly ACCRUE_LUA = `
    local key = KEYS[1]
    local now = tonumber(ARGV[1])
    local playing = ARGV[2]
    local maxGap = tonumber(ARGV[3])
    local milestoneSec = tonumber(ARGV[4])
    local ttl = tonumber(ARGV[5])

    local prevPlaying = redis.call('HGET', key, 'isPlaying')
    local lastAt = tonumber(redis.call('HGET', key, 'lastBeatAt'))
    local listen = tonumber(redis.call('HGET', key, 'listenSeconds')) or 0
    local awarded = tonumber(redis.call('HGET', key, 'milestonesAwarded')) or 0

    if lastAt ~= nil and prevPlaying == 'true' then
      local delta = (now - lastAt) / 1000
      if delta < 0 then delta = 0 end
      if delta > maxGap then delta = maxGap end
      listen = listen + delta
    end

    local total = math.floor(listen / milestoneSec)
    local newMilestones = total - awarded
    if newMilestones < 0 then newMilestones = 0 end
    awarded = awarded + newMilestones

    redis.call('HSET', key, 'isPlaying', playing, 'lastBeatAt', now,
      'listenSeconds', listen, 'milestonesAwarded', awarded)
    redis.call('EXPIRE', key, ttl)

    return { tostring(listen), tostring(newMilestones) }
  `;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly duoService: DuoService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Synergy trigger: sustained co-listening. Each heartbeat feeds the
   * accumulator; crossing a 5-minute milestone emits `duo.synergy.award`
   * (+10) and notifies the room. Errors are swallowed so a bad beat never
   * crashes the event bus.
   */
  @OnEvent(ORBIT_HEARTBEAT)
  async handleHeartbeat(event: OrbitHeartbeatEvent): Promise<void> {
    try {
      const [listenSeconds, newMilestones] = await this.accrue(event);
      if (newMilestones <= 0) {
        return;
      }

      const points = newMilestones * AudioOrbitService.POINTS_PER_MILESTONE;
      this.eventEmitter.emit(DUO_SYNERGY_AWARD, {
        duoId: event.duoId,
        points,
        occurredAt: new Date(event.at),
      } satisfies SynergyAwardEvent);

      this.realtimeGateway.emitToDuo(event.duoId, 'orbit:milestone', {
        listenSeconds: Math.floor(listenSeconds),
        pointsAwarded: points,
      });

      this.logger.log(
        `Orbit synergy milestone duo=${event.duoId} +${points} (listen=${Math.floor(
          listenSeconds,
        )}s)`,
      );
    } catch (error) {
      this.logger.error(
        `Orbit heartbeat handling failed for duo=${event.duoId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  private async accrue(event: OrbitHeartbeatEvent): Promise<[number, number]> {
    const result = (await this.redis.eval(
      AudioOrbitService.ACCRUE_LUA,
      1,
      `orbit:listen:${event.duoId}`,
      event.at,
      event.isPlaying ? 'true' : 'false',
      AudioOrbitService.MAX_BEAT_GAP_SECONDS,
      AudioOrbitService.MILESTONE_SECONDS,
      AudioOrbitService.SESSION_TTL,
    )) as [string, string];
    return [Number(result[0]), Number(result[1])];
  }

  /**
   * Register the active track for a Duo (members only), resolve its
   * cross-platform links, persist the session, and push `orbit:track`
   * to the room so the partner can open it on their platform.
   */
  async startSession(
    userId: string,
    duoId: string,
    trackUrl: string,
  ): Promise<OrbitSession> {
    await this.duoService.getDuoSpace(userId, duoId); // membership (throws 403/404)

    const track = await this.resolveLinks(trackUrl);
    const startedAt = new Date().toISOString();

    const session: OrbitSession = {
      ...track,
      duoId,
      startedBy: userId,
      startedAt,
    };

    await this.redis.set(
      this.sessionKey(duoId),
      JSON.stringify(session),
      'EX',
      AudioOrbitService.SESSION_TTL,
    );

    // Broadcast the new track + resolved links to both members.
    this.realtimeGateway.emitToDuo(duoId, 'orbit:track', session);

    return session;
  }

  /** Read the active cross-listening session (members only). */
  async getSession(userId: string, duoId: string): Promise<OrbitSession | null> {
    await this.duoService.getDuoSpace(userId, duoId);
    const raw = await this.redis.get(this.sessionKey(duoId));
    return raw ? (JSON.parse(raw) as OrbitSession) : null;
  }

  // ── Odesli translation layer ───────────────────────────────────────

  /**
   * Resolve a track URL to its cross-platform links, with a Redis cache.
   * On any external failure we degrade gracefully: the source link is
   * still returned (resolved=false) so the session never hard-fails.
   */
  async resolveLinks(trackUrl: string): Promise<ResolvedTrack> {
    const cacheKey = this.odesliCacheKey(trackUrl);
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as ResolvedTrack;
    }

    try {
      const resolved = await this.fetchFromOdesli(trackUrl);
      // Only cache successful resolutions.
      await this.redis.set(
        cacheKey,
        JSON.stringify(resolved),
        'EX',
        AudioOrbitService.ODESLI_CACHE_TTL,
      );
      return resolved;
    } catch (error) {
      this.logger.warn(
        `Odesli resolution failed for ${trackUrl}: ${
          error instanceof Error ? error.message : 'unknown error'
        } — degrading to source-only`,
      );
      return this.degraded(trackUrl);
    }
  }

  private async fetchFromOdesli(trackUrl: string): Promise<ResolvedTrack> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      AudioOrbitService.ODESLI_TIMEOUT_MS,
    );
    try {
      const url = `${ODESLI_ENDPOINT}?url=${encodeURIComponent(
        trackUrl,
      )}&userCountry=US`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Odesli responded ${res.status}`);
      }
      const data = (await res.json()) as OdesliResponse;
      return this.parseOdesli(trackUrl, data);
    } finally {
      clearTimeout(timer);
    }
  }

  private parseOdesli(trackUrl: string, data: OdesliResponse): ResolvedTrack {
    const entity = data.entityUniqueId
      ? data.entitiesByUniqueId?.[data.entityUniqueId]
      : undefined;
    const platforms = data.linksByPlatform ?? {};

    return {
      resolved: true,
      title: entity?.title ?? null,
      artist: entity?.artistName ?? null,
      sourcePlatform: AudioOrbitService.detectPlatform(trackUrl),
      sourceUrl: trackUrl,
      spotifyUrl: platforms.spotify?.url ?? null,
      appleMusicUrl: platforms.appleMusic?.url ?? null,
      youtubeUrl: platforms.youtubeMusic?.url ?? platforms.youtube?.url ?? null,
    };
  }

  /** Source-only fallback used when Odesli is unreachable. */
  private degraded(trackUrl: string): ResolvedTrack {
    const platform = AudioOrbitService.detectPlatform(trackUrl);
    return {
      resolved: false,
      title: null,
      artist: null,
      sourcePlatform: platform,
      sourceUrl: trackUrl,
      spotifyUrl: platform === 'spotify' ? trackUrl : null,
      appleMusicUrl: platform === 'appleMusic' ? trackUrl : null,
      youtubeUrl: null,
    };
  }

  private static detectPlatform(trackUrl: string): MusicPlatform {
    if (/spotify/i.test(trackUrl)) return 'spotify';
    if (/music\.apple\.com/i.test(trackUrl)) return 'appleMusic';
    return 'unknown';
  }

  private sessionKey(duoId: string): string {
    return `orbit:session:${duoId}`;
  }

  private odesliCacheKey(trackUrl: string): string {
    return `orbit:odesli:${trackUrl}`;
  }
}

// ── Minimal typing of the slice of the Odesli response we consume ─────

interface OdesliPlatformLink {
  url?: string;
}

interface OdesliEntity {
  title?: string;
  artistName?: string;
}

interface OdesliResponse {
  entityUniqueId?: string;
  entitiesByUniqueId?: Record<string, OdesliEntity>;
  linksByPlatform?: {
    spotify?: OdesliPlatformLink;
    appleMusic?: OdesliPlatformLink;
    youtubeMusic?: OdesliPlatformLink;
    youtube?: OdesliPlatformLink;
  };
}
