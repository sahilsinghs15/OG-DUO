/**
 * Domain-event contract for Synergy point calculations.
 *
 * This is the seam other scopes (Lounge co-watching, Audio Orbit,
 * Spark Chat, Duo Beacons) emit onto when an interaction earns points.
 * They stay decoupled from persistence: they emit `DUO_SYNERGY_AWARD`
 * with a payload, and DuoService applies it to the bond.
 *
 *   eventEmitter.emit(DUO_SYNERGY_AWARD, { duoId, points } satisfies SynergyAwardEvent)
 */
export const DUO_SYNERGY_AWARD = 'duo.synergy.award' as const;

export interface SynergyAwardEvent {
  /** The Duo whose synergy should be incremented. */
  readonly duoId: string;
  /** Points earned by this interaction (positive). */
  readonly points: number;
  /** When the interaction happened. Defaults to now if omitted. */
  readonly occurredAt?: Date;
}
