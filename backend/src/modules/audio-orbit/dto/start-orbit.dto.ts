import { IsString, IsUUID, Matches, MaxLength } from 'class-validator';

/** A Spotify or Apple Music track URL/URI. */
const SPOTIFY_OR_APPLE =
  /^(https?:\/\/(open\.spotify\.com|([a-z]+\.)?music\.apple\.com)\/|spotify:)/i;

/** Payload for POST /v1/audio-orbit/session. */
export class StartOrbitDto {
  @IsUUID('4')
  readonly duoId!: string;

  /**
   * The track link the initiator is listening to. Restricted to Spotify
   * / Apple Music so the Odesli layer has a valid entity to translate.
   */
  @IsString()
  @MaxLength(2048)
  @Matches(SPOTIFY_OR_APPLE, {
    message: 'trackUrl must be a Spotify or Apple Music link',
  })
  readonly trackUrl!: string;
}
