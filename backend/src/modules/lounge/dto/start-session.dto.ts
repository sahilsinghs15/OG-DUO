import { Matches } from 'class-validator';

/** Payload for starting a co-watch session: the YouTube video to watch. */
export class StartSessionDto {
  /** A YouTube video id — exactly 11 url-safe characters. */
  @Matches(/^[A-Za-z0-9_-]{11}$/, {
    message: 'videoId must be a valid 11-character YouTube id',
  })
  readonly videoId!: string;
}
