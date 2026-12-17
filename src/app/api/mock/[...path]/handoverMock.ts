import { NextResponse, type NextRequest } from "next/server";

import type { Handover, HandoverSide } from "@/lib/api/handoverTypes";
import { toLagosLocalIso } from "@/lib/utils/lagosTime";

/**
 * Dev-only handovers, following the backend handover guide. Seeded with one to
 * give (ho-1, driver swap), one to receive (ho-2, vehicle swap, code 123456),
 * one completed (ho-3) and one driver swap to receive (ho-4, code 654321, whose
 * participants carry `userId`). State lasts until the dev server restarts.
 */
const at = (minutes = 0) => toLagosLocalIso(new Date(Date.now() + minutes * 60_000));
const ME = { id: "mock-driver", name: "Adaeze Okafor", phone: "+234 801 234 5678" };
const OTHER = { id: "driver-2", name: "Tunde Bakare", phone: "+234 803 000 1122" };
const CAR = { id: "veh-1", name: "Honda Accord", plate: "LAG-567-ABJ" };
const NEW_CAR = { id: "veh-2", name: "Toyota Corolla", plate: "LAG-318-APP" };

const base = {
  meetupLocation: "Ikeja City Mall, car park",
  meetupLat: 6.6018,
  meetupLng: 3.3515,
  initiatedAt: at(-5),
  expiresAt: at(115),
};

const SEED: Handover[] = [
  { ...base, id: "ho-1", tripId: "trip-1", type: "DRIVER_SWAP", status: "PENDING", outgoingDriver: ME, incomingDriver: OTHER, outgoingVehicle: CAR },
  { ...base, id: "ho-2", tripId: "trip-2", type: "VEHICLE_SWAP", status: "IN_PROGRESS", outgoingDriver: OTHER, incomingDriver: ME, outgoingVehicle: CAR, incomingVehicle: NEW_CAR },
  { ...base, id: "ho-3", tripId: "trip-3", type: "DRIVER_SWAP", status: "COMPLETED", outgoingDriver: ME, incomingDriver: OTHER, outgoingVehicle: CAR, initiatedAt: at(-1500), completedAt: at(-1440) },
  {
    ...base,
    id: "ho-4",
    tripId: "trip-4",
    type: "DRIVER_SWAP",
    status: "AWAITING_CHECKLIST",
    outgoingDriver: { userId: OTHER.id, name: OTHER.name },
    incomingDriver: { userId: ME.id, name: ME.name },
    outgoingVehicle: CAR,
    tripConfirmedAt: at(-3),
    identityVerifiedAt: at(-2),
    outgoingChecklist: { trackerId: "hotr-ho-4-OUTGOING", side: "OUTGOING", result: "PASS" },
  },
];

interface MockState {
  handovers: Handover[];
  codes: Map<string, { code: string; attempts: number; regenerations: number }>;
  /** trackerId → what has been sent for it. */
  reports: Map<string, { handoverId: string; side: HandoverSide; steps: Set<string> }>;
}

// On globalThis: the dev server reloads this module when it compiles a new screen.
const store = globalThis as typeof globalThis & { handoverMock?: MockState };
const {
  handovers: HANDOVERS,
  codes,
  reports,
} = (store.handoverMock ??= {
  handovers: SEED,
  codes: new Map([
    ["ho-2", { code: "123456", attempts: 0, regenerations: 0 }],
    ["ho-4", { code: "654321", attempts: 0, regenerations: 0 }],
  ]),
  reports: new Map(),
});

const ok = <T>(data: T, message = "Request successful") =>
  NextResponse.json({ status: "SUCCESSFUL", message, data, timestamp: at() });
const fail = (status: number, errorCode: string, message: string) =>
  NextResponse.json({ status: "FAILED", errorCode, message, timestamp: at() }, { status });

const needsReport = (handover: Handover, side: HandoverSide) => side === "INCOMING" || handover.type === "DRIVER_SWAP";
const passed = (handover: Handover, side: HandoverSide) =>
  !needsReport(handover, side) ||
  (side === "OUTGOING" ? handover.outgoingChecklist : handover.incomingChecklist)?.result === "PASS";

const view = (handover: Handover): Handover => {
  const ready = passed(handover, "OUTGOING") && passed(handover, "INCOMING");
  const open = !["PENDING", "COMPLETED", "BLOCKED", "EXPIRED", "CANCELLED"].includes(handover.status);
  if (open && handover.identityVerifiedAt) {
    handover.status = ready && codes.has(handover.id) ? "AWAITING_ACCEPTANCE" : "AWAITING_CHECKLIST";
  }
  return {
    ...handover,
    canGenerateCode: open && Boolean(handover.tripConfirmedAt && handover.identityVerifiedAt),
    canAccept: open && ready && codes.has(handover.id),
  };
};

const act = async (request: NextRequest, handover: Handover, action: string) => {
  const body = (await request.json().catch(() => ({}))) as { code?: string; reason?: string; method?: Handover["identityMethod"] };

  if (action !== "cancel" && handover.expiresAt && handover.expiresAt <= at()) {
    return fail(410, "GONE", "The handover window has closed.");
  }

  if (action === "start") handover.status = "IN_PROGRESS";
  else if (action === "confirm-trip") handover.tripConfirmedAt = at();
  else if (action === "verify-incoming") {
    handover.identityVerifiedAt = at();
    handover.identityMethod = body.method;
  } else if (action === "code" || action === "code/regenerate") {
    const existing = codes.get(handover.id);
    if (action === "code" && existing) return fail(400, "INVALID_OPERATION", "A code is already active. Create a new one instead.");
    if ((existing?.regenerations ?? 0) >= 3) return fail(429, "TOO_MANY_REQUESTS", "No more new codes are allowed for this handover.");
    const code = String(Math.floor(100000 + Math.random() * 900000));
    codes.set(handover.id, { code, attempts: 0, regenerations: existing ? existing.regenerations + 1 : 0 });
    return ok({ handoverId: handover.id, code, expiresAt: at(10), attemptsRemaining: 5 });
  } else if (action === "accept") {
    if (!request.headers.get("Idempotency-Key")) return fail(400, "VALIDATION_ERROR", "Idempotency-Key is required.");
    if (!passed(handover, "INCOMING") || !passed(handover, "OUTGOING")) {
      return fail(400, "INVALID_OPERATION", "The required checklist has not passed yet.");
    }
    const code = codes.get(handover.id);
    if (!code) return fail(400, "BAD_REQUEST", "There is no active code yet.");
    if (body.code !== code.code) {
      code.attempts += 1;
      if (code.attempts < 5) return fail(400, "BAD_REQUEST", `Wrong code. ${5 - code.attempts} tries left.`);
      handover.status = "BLOCKED";
      handover.blockedReason = "Too many wrong codes.";
      return fail(403, "FORBIDDEN", handover.blockedReason);
    }
    handover.status = "COMPLETED";
    handover.completedAt = at();
  } else if (action === "cancel") {
    if (!body.reason) return fail(400, "VALIDATION_ERROR", "A reason is required.");
    handover.status = "CANCELLED";
    handover.cancelledReason = body.reason;
  } else return fail(404, "NOT_FOUND", "Unknown action.");

  return ok(view(handover));
};

const part = (done: boolean) => ({ photosCaptured: done ? 4 : 0, photosNotCaptured: done ? 0 : 4, valid: done });
const summary = (handover: Handover, steps: Set<string>) => {
  const vehicle = handover.incomingVehicle ?? handover.outgoingVehicle;
  return {
    exteriorPhotos: part(steps.has("exterior")),
    interiorPhotos: part(steps.has("interior")),
    vehicleHealthCheckPhotos: part(steps.has("vehicle-health-check")),
    driverPhoto: part(steps.has("driver-photo")),
    totalCompletionTime: "3 min",
    vehicleInfo: { vehicleName: vehicle?.name, vehicleIdentifier: vehicle?.plate },
  };
};

/** The checklist calls made for a handover report. Anything else is left to the main mock. */
const checklist = async (request: NextRequest, path: string) => {
  const step = path.match(/^driver-app\/checklists\/(exterior|interior|vehicle-health-check|driver-photo)$/)?.[1];

  if (step && request.method !== "GET") {
    const body = (await request.clone().json()) as { handoverId?: string; checklistTrackerId?: string; checklistType?: string };
    let trackerId = body.checklistTrackerId;
    const handover = HANDOVERS.find((item) => item.id === body.handoverId);

    if (step === "exterior" && handover) {
      const side: HandoverSide = body.checklistType === "POST_TRIP" ? "OUTGOING" : "INCOMING";
      trackerId = `hotr-${handover.id}-${side}`;
      reports.set(trackerId, { handoverId: handover.id, side, steps: new Set() });
      const checklistView = { trackerId, side, result: "PENDING" as const };
      if (side === "OUTGOING") handover.outgoingChecklist = checklistView;
      else handover.incomingChecklist = checklistView;
    }

    const report = trackerId ? reports.get(trackerId) : undefined;
    if (!report) return undefined;
    report.steps.add(step);
    return ok({ checklistTrackerId: trackerId, rideImages: [] });
  }

  const match = path.match(/^driver-app\/checklists\/([^/]+)\/(summary|aggregate|submit)$/);
  const report = match ? reports.get(decodeURIComponent(match[1])) : undefined;
  const handover = HANDOVERS.find((item) => item.id === report?.handoverId);
  if (!match || !report || !handover) return undefined;

  if (match[2] === "summary") return ok(summary(handover, report.steps));
  if (match[2] === "aggregate") {
    return ok({ preTripSummary: summary(handover, new Set()), postTripSummary: summary(handover, report.steps) });
  }

  const checklistView = report.side === "OUTGOING" ? handover.outgoingChecklist : handover.incomingChecklist;
  if (checklistView) checklistView.result = "PASS";
  return ok({
    checklistTrackerId: match[1],
    checklistType: report.side === "OUTGOING" ? "POST_TRIP" : "PRE_TRIP",
    driverId: ME.id,
    status: report.side === "OUTGOING" ? "POST_RIDE_CLOSED" : "PRE_RIDE_CLOSED",
  });
};

export const handleHandoverMock = async (request: NextRequest, path: string) => {
  if (path === "driver-app/handovers") {
    return ok({ content: HANDOVERS.map(view), currentPage: 0, pageSize: 50, totalItems: HANDOVERS.length, totalPages: 1 });
  }

  const match = path.match(/^driver-app\/handovers\/([^/]+)(?:\/(.+))?$/);
  if (!match) return checklist(request, path);

  const handover = HANDOVERS.find((item) => item.id === match[1]);
  if (!handover) return fail(404, "NOT_FOUND", "Handover not found.");
  return match[2] ? act(request, handover, match[2]) : ok(view(handover));
};
