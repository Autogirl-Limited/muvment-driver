import { NextResponse, type NextRequest } from "next/server";

/**
 * Dev-only: a driver assigned a Lexus (odometer in miles) who is on a trip with
 * a Prado today. Photos checked against the Lexus look like another car, and
 * the dashboard is the Prado's. PUT mock/report-car {"mustChoose": true} starts
 * over with trips on two cars; {"vehicleId": "veh-lexus", "miles": true} starts
 * with the exterior saved under that car and a dashboard in miles; {"cars": 1}
 * leaves only the Lexus and {"cars": 0} no car at all. The plate in the photos
 * is the Prado's. 758 finds two cars by plate, 204 one.
 */
const CARS = {
  rx: { vehicleId: "veh-rx", vehicleIdentifier: "EPE-758JS", vehicleName: "Lexus RX350", lastKm: 90_000 },
  lexus: { vehicleId: "veh-lexus", vehicleIdentifier: "KJA-956JY", vehicleName: "Lexus GX460", lastKm: 181_262 },
  prado: { vehicleId: "veh-prado", vehicleIdentifier: "KSF-758HL", vehicleName: "Toyota Prado", lastKm: 63_519 },
  camry: { vehicleId: "veh-camry", vehicleIdentifier: "LND-204AA", vehicleName: "Toyota Camry", lastKm: 40_000 },
};
type Car = (typeof CARS)[keyof typeof CARS];

const start = () => ({
  cars: 2,
  checks: new Map<string, object>(),
  confirmed: false,
  miles: false,
  mustChoose: false,
  readingId: Date.now(),
  readingUrl: "",
  submitted: undefined as unknown,
  vehicleId: undefined as string | undefined,
});
// Survives the dev server reloading this file.
const holder = globalThis as typeof globalThis & { mockReportCar?: ReturnType<typeof start> };
const state = () => (holder.mockReportCar ??= start());

const ok = <T>(data: T) =>
  NextResponse.json({ status: "SUCCESSFUL", message: "Request successful", data, timestamp: new Date().toISOString() });
const carOf = (id?: string | null): Car => Object.values(CARS).find((car) => car.vehicleId === id) ?? CARS.prado;

const option = ({ vehicleId, vehicleIdentifier, vehicleName }: Car, hour?: number) => ({
  source: hour ? "TRIP" : "ASSIGNED",
  tripStartAt: hour ? `${new Date().toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00:00` : null,
  vehicleId,
  vehicleIdentifier,
  vehicleName,
});

const sideCheck = (imageUrl: string, side: string, vehicleId: string) => ({
  createdAt: new Date().toISOString(),
  id: imageUrl,
  imageUrl,
  needsReview: false,
  newDamages: [],
  plateMatches: vehicleId === CARS.prado.vehicleId,
  plateVehicle: vehicleId === CARS.prado.vehicleId ? null : { ...option(CARS.prado), source: "FLEET" },
  outcome: vehicleId === CARS.lexus.vehicleId ? "DIFFERENT_CAR" : "NO_CHANGE",
  side,
  status: "COMPLETED",
  vehicleId,
});

const reading = () => {
  const { miles, readingId, readingUrl, vehicleId } = state();
  const car = carOf(vehicleId);

  return {
    checklistType: "PRE_TRIP",
    flags: miles ? ["MILES_CONVERTED"] : [],
    fuelPercent: 60,
    id: `reading-${readingId}`,
    imageUrl: readingUrl,
    maxExpectedOdometerKm: car.lastKm + 1_000,
    needsReview: false,
    odometerKm: miles ? 181_300 : 63_560,
    previousOdometerKm: car.lastKm,
    status: "COMPLETED",
    vehicleId: car.vehicleId,
    warningLights: [],
  };
};

/** The car part of the Pre-Ride summary, once the exterior is saved. */
export const mockReportVehicleInfo = () => {
  const { confirmed, vehicleId } = state();
  if (!vehicleId) return undefined;
  const { vehicleIdentifier, vehicleName } = carOf(vehicleId);

  return { confirmed, vehicleId, vehicleIdentifier, vehicleName };
};

export const isMockReportNew = () => holder.mockReportCar !== undefined && !state().vehicleId;

export const handleReportCarMock = async (request: NextRequest, path: string) => {
  const body = request.method === "GET" ? {} : await request.clone().json().catch(() => ({}));

  if (path === "mock/report-car") {
    if (request.method === "PUT") {
      holder.mockReportCar = { ...start(), cars: body.cars ?? 2, miles: Boolean(body.miles), mustChoose: Boolean(body.mustChoose), vehicleId: body.vehicleId };
    }
    return ok({ ...state(), checks: [...state().checks.values()] });
  }
  if (path === "driver-app/checklists/vehicles/search") {
    const digits = request.nextUrl.searchParams.get("plate") ?? "";
    return ok(
      Object.values(CARS)
        .filter((car) => car.vehicleIdentifier.replace(/\D/g, "").includes(digits))
        .map((car) => ({ ...option(car), source: "FLEET" })),
    );
  }
  if (path === "driver-app/checklists/vehicles" && state().cars < 2) {
    return ok({ mustChoose: false, vehicles: state().cars ? [option(CARS.lexus)] : [] });
  }
  if (path === "driver-app/checklists/vehicles") {
    return ok({
      mustChoose: state().mustChoose,
      suggestedVehicleId: CARS.prado.vehicleId,
      vehicles: [option(CARS.prado, 9), ...(state().mustChoose ? [option(CARS.camry, 14)] : []), option(CARS.lexus)],
    });
  }
  if (/^driver-app\/checklists\/[^/]+\/vehicle$/.test(path) && request.method === "PUT") {
    const current = state();
    current.confirmed = current.vehicleId === body.vehicleId;
    current.vehicleId = body.vehicleId;
    if (!current.confirmed) current.readingId += 1;
    return ok(null);
  }
  if (path === "driver-app/checklists/photo-checks") {
    if (request.method === "GET") return ok(state().checks.get(request.nextUrl.searchParams.get("imageUrl") ?? "") ?? null);
    const check = sideCheck(body.imageUrl, body.side, body.vehicleId ?? CARS.prado.vehicleId);
    state().checks.set(body.imageUrl, check);
    return ok(check);
  }
  if (path === "driver-app/checklists/exterior") {
    state().submitted = body;
    state().vehicleId = body.vehicleId;
    state().confirmed = Boolean(body.vehicleConfirmed);
    return ok({ checklistTrackerId: "tracker-1" });
  }
  if (/^driver-app\/checklists\/[^/]+\/dashboard-reading$/.test(path)) {
    if (request.method === "POST") state().readingUrl = body.imageUrl;
    return ok(state().readingUrl ? reading() : null);
  }
  if (/^driver-app\/checklists\/[^/]+\/condition-report$/.test(path)) return ok(null);
  return undefined;
};
