import { IsUUID } from 'class-validator';

/** Payload for POST /v1/beacons/send. Sender comes from the JWT. */
export class SendBeaconDto {
  /** The bonded partner to ping. */
  @IsUUID('4')
  readonly partnerId!: string;
}
