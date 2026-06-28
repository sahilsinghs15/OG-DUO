/** Result of a successful beacon dispatch. */
export interface BeaconResult {
  readonly delivered: true;
  /** Beacons the sender has left for this partner today. */
  readonly remaining: number;
}
