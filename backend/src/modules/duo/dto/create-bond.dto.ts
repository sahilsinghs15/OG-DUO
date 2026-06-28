import { IsUUID } from 'class-validator';

/**
 * Payload for POST /v1/duos/bond. The initiator is taken from the
 * authenticated principal (never the body), so the client only supplies
 * the partner to bond with.
 */
export class CreateBondDto {
  /** UUID of the user to form a Duo with. */
  @IsUUID('4')
  readonly partnerId!: string;
}
