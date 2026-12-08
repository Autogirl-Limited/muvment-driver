/** Vehicle handover (/driver-app/handovers). Dates are Lagos local time without an offset. */
export type HandoverType = "DRIVER_SWAP" | "VEHICLE_SWAP";

export type HandoverStatus =
  | "PENDING"
  | "IN_PROGRESS"
  | "AWAITING_CHECKLIST"
  | "AWAITING_ACCEPTANCE"
  | "COMPLETED"
  | "BLOCKED"
  | "EXPIRED"
  | "CANCELLED";

export type HandoverSide = "OUTGOING" | "INCOMING";
export type HandoverChecklistResult = "PENDING" | "PASS" | "FAIL";
export type VerificationMethod = "DRIVERS_LICENCE" | "NIN_SLIP" | "PASSPORT" | "STAFF_ID" | "IN_PERSON";

/** The guide says `id`; the server's API description says `userId`. Either is accepted. */
export interface HandoverParticipant {
  id?: string | null;
  userId?: string | null;
  name?: string | null;
  phone?: string | null;
}

export interface HandoverVehicle {
  id: string;
  name?: string | null;
  plate?: string | null;
}

export interface HandoverChecklistView {
  trackerId: string;
  side: HandoverSide;
  vehicleId?: string | null;
  result: HandoverChecklistResult;
  completedAt?: string | null;
}

export interface HandoverSummary {
  id: string;
  tripId: string;
  type: HandoverType;
  status: HandoverStatus;
  outgoingDriver: HandoverParticipant;
  incomingDriver: HandoverParticipant;
  meetupLocation?: string | null;
  initiatedAt?: string | null;
  expiresAt?: string | null;
  completedAt?: string | null;
}

export interface Handover extends HandoverSummary {
  bookingId?: string | null;
  outgoingVehicle?: HandoverVehicle | null;
  incomingVehicle?: HandoverVehicle | null;
  meetupLat?: number | null;
  meetupLng?: number | null;
  tripConfirmedAt?: string | null;
  identityVerifiedAt?: string | null;
  identityMethod?: VerificationMethod | null;
  outgoingChecklist?: HandoverChecklistView | null;
  incomingChecklist?: HandoverChecklistView | null;
  acceptedAt?: string | null;
  blockedReason?: string | null;
  cancelledReason?: string | null;
  overrideReason?: string | null;
  canGenerateCode?: boolean;
  canAccept?: boolean;
}

export interface HandoverCode {
  handoverId: string;
  code: string;
  expiresAt: string;
  attemptsRemaining: number;
}
