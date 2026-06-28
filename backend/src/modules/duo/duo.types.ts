/**
 * Client-facing shapes for the Duo scope. A "space" is one Duo viewed
 * from a particular member's perspective — i.e. with the *other* member
 * resolved as `partner`.
 */

/** The partner member of a Duo, projected for the client. */
export interface DuoPartner {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

/** A Duo Core Space as seen by one of its two members. */
export interface DuoSpace {
  readonly id: string;
  readonly partner: DuoPartner | null;
  readonly synergyScore: number;
  readonly streakCount: number;
  readonly lastInteractionTimestamp: Date;
}
