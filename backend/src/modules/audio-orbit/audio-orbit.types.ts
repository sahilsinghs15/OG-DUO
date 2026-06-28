/** Source streaming platform of a submitted track. */
export type MusicPlatform = 'spotify' | 'appleMusic' | 'unknown';

/**
 * Cross-platform resolution of a single track, produced by the Odesli
 * (Songlink) mapping layer. `resolved=false` means the external lookup
 * failed and only the source link is trustworthy (graceful degradation).
 */
export interface ResolvedTrack {
  readonly resolved: boolean;
  readonly title: string | null;
  readonly artist: string | null;
  readonly sourcePlatform: MusicPlatform;
  readonly sourceUrl: string;
  readonly spotifyUrl: string | null;
  readonly appleMusicUrl: string | null;
  readonly youtubeUrl: string | null;
}

/** A live cross-listening session for a Duo (ephemeral, in Redis). */
export interface OrbitSession extends ResolvedTrack {
  readonly duoId: string;
  /** User id that set the current track. */
  readonly startedBy: string;
  readonly startedAt: string;
}
