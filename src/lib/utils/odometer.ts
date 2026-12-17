import type { DashboardReading } from "@/lib/api/types";

/** What the car's dashboard shows. The server always stores km. */
export type OdometerUnit = "km" | "miles";

const KM_PER_MILE = 1.609344;

export const toKm = (value: number, unit: OdometerUnit) => (unit === "miles" ? Math.round(value * KM_PER_MILE) : value);

export const fromKm = (km: number, unit: OdometerUnit) => (unit === "miles" ? Math.round(km / KM_PER_MILE) : km);

export const formatOdometer = (km: number, unit: OdometerUnit) =>
  `${Math.round(fromKm(km, unit)).toLocaleString("en-US")} ${unit}`;

/** The unit the server saw on this dashboard. */
export const unitOfReading = (reading?: DashboardReading | null): OdometerUnit =>
  reading?.flags.includes("MILES_CONVERTED") ? "miles" : "km";

/** Rounding miles to km can move a value by a km or so. */
const ROUNDING_KM = 2;

/** Whether this mileage can't be the car's: below its last reading, or further than it could have gone since. */
export const isOdometerOffForCar = (reading: DashboardReading | undefined, km: number | undefined, carId?: string) => {
  if (!reading || km === undefined || typeof reading.previousOdometerKm !== "number") return false;
  if (reading.vehicleId && carId && reading.vehicleId !== carId) return false; // compared with the car before a change

  return (
    km < reading.previousOdometerKm - ROUNDING_KM ||
    (typeof reading.maxExpectedOdometerKm === "number" && km > reading.maxExpectedOdometerKm + ROUNDING_KM)
  );
};
