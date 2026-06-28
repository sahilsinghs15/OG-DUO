import { IsBoolean, IsString, IsUUID, MaxLength } from 'class-validator';

/** Ephemeral Spark Chat message relayed to the duo room (never persisted). */
export class SparkMessageDto {
  @IsUUID('4')
  readonly duoId!: string;

  @IsString()
  @MaxLength(2000)
  readonly text!: string;
}

/** Transient typing indicator relayed to the partner. */
export class SparkTypingDto {
  @IsUUID('4')
  readonly duoId!: string;

  @IsBoolean()
  readonly isTyping!: boolean;
}
