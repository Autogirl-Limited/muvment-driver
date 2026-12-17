import type {
  HandoverParticipant,
  HandoverSide,
  HandoverStatus,
  HandoverSummary,
  HandoverType,
  VerificationMethod,
} from "@/lib/api/handoverTypes";
import { parseLagosMs } from "@/lib/utils/lagosTime";
import { storage } from "@/lib/utils/storage";

const ACTIVE: HandoverStatus[] = ["PENDING", "IN_PROGRESS", "AWAITING_CHECKLIST", "AWAITING_ACCEPTANCE"];

export const isHandoverActive = (status: HandoverStatus) => ACTIVE.includes(status);

/** The window can close before the server flips the status: `expiresAt` wins. */
export const getHandoverStatus = (handover: HandoverSummary, now = Date.now()): HandoverStatus => {
  const expiresAt = parseLagosMs(handover.expiresAt);
  return isHandoverActive(handover.status) && expiresAt !== undefined && expiresAt <= now ? "EXPIRED" : handover.status;
};

export const getHandoverSide = (
  handover: HandoverSummary | undefined,
  myIds: (string | null | undefined)[],
): HandoverSide | undefined => {
  if (!handover) return undefined;
  const isMe = (participant?: HandoverParticipant) =>
    [participant?.id, participant?.userId].some((id) => Boolean(id) && myIds.includes(id));
  if (isMe(handover.outgoingDriver)) return "OUTGOING";
  if (isMe(handover.incomingDriver)) return "INCOMING";
  return undefined;
};

export const handoverRoute = (id: string) => `/handover/${encodeURIComponent(id)}`;

export const HANDOVER_STATUS_UI: Record<
  HandoverStatus,
  { label: string; tone: "neutral" | "success" | "warning" | "danger" | "accent" }
> = {
  PENDING: { label: "Not started", tone: "warning" },
  IN_PROGRESS: { label: "In progress", tone: "accent" },
  AWAITING_CHECKLIST: { label: "Waiting for report", tone: "accent" },
  AWAITING_ACCEPTANCE: { label: "Waiting for code", tone: "accent" },
  COMPLETED: { label: "Completed", tone: "success" },
  BLOCKED: { label: "Blocked", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const HANDOVER_TYPE_LABEL: Record<HandoverType, string> = {
  DRIVER_SWAP: "Driver swap",
  VEHICLE_SWAP: "Vehicle swap",
};

export const VERIFICATION_METHODS: { value: VerificationMethod; label: string }[] = [
  { value: "DRIVERS_LICENCE", label: "Driver's licence" },
  { value: "NIN_SLIP", label: "NIN slip" },
  { value: "PASSPORT", label: "Passport" },
  { value: "STAFF_ID", label: "Staff ID" },
  { value: "IN_PERSON", label: "I know them (in person)" },
];

/* ---------------------------------------------------------------- accept key */

const createUuid = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/** One Idempotency-Key per handover, kept across reloads so a retried accept never transfers twice. */
export const getAcceptKey = (handoverId: string) => {
  const key = `handover-accept:${handoverId}`;
  const saved = storage.get(key);
  if (saved) return saved;
  const fresh = createUuid();
  storage.set(key, fresh);
  return fresh;
};
