"use client";

import { useEffect, useState } from "react";

import { getApiErrorMessage } from "@/lib/api/errors";
import { useReportVehicles, useSetReportVehicle } from "@/lib/api/hooks/usePreRideChecklist";
import type { ChecklistType, PhotoCheck, ReportVehicleOption } from "@/lib/api/types";
import { toLagosDate } from "@/lib/utils/lagosTime";
import { storage } from "@/lib/utils/storage";
import { useToast } from "@/providers/ToastProvider";

/** The car a report is about. `identifier` is the plate. */
export interface ReportCar {
  id?: string;
  name?: string;
  identifier?: string;
  imageUrl?: string;
  option?: ReportVehicleOption;
}

export const carLabel = (car: ReportCar) => [car.name, car.identifier].filter(Boolean).join(" · ");

/** A car from the server, as the report screens use it. */
export const toReportCar = (option: ReportVehicleOption): ReportCar => ({
  id: option.vehicleId,
  identifier: option.vehicleIdentifier?.trim() || undefined,
  imageUrl: option.vehicleImageUrl || undefined,
  name: option.vehicleName?.trim() || undefined,
  option,
});

const checksOf = (checks: PhotoCheck[] | undefined, carId?: string) =>
  (checks ?? []).filter(
    (check) => check.status === "COMPLETED" && (!check.vehicleId || !carId || check.vehicleId === carId),
  );

/** The car whose number plate is in one of the photos, when it isn't this one. */
export const plateCarOf = (checks: PhotoCheck[] | undefined, carId?: string): ReportCar | undefined => {
  const option = checksOf(checks, carId).find((check) => check.plateVehicle)?.plateVehicle;

  return option ? toReportCar(option) : undefined;
};

/** A photo shows another car: by its plate, or by its looks when no photo shows this car's own plate. */
export const hasOtherCarPhoto = (checks: PhotoCheck[] | undefined, carId?: string) => {
  const own = checksOf(checks, carId);

  return (
    own.some((check) => check.plateVehicle) ||
    (own.some((check) => check.outcome === "DIFFERENT_CAR") && !own.some((check) => check.plateMatches))
  );
};

/**
 * Which car a report is about. A new report has no car until the driver says
 * which one they are driving (step 1): the day's trips and the assigned car are
 * only offered, never assumed. Once the exterior is saved the server holds the
 * car, and confirming or changing it goes there.
 */
export const useReportCar = ({
  checklistType,
  fixedCar,
  hasSavedExterior,
  savedCar,
  savedConfirmed,
  trackerId,
  userId,
}: {
  checklistType: ChecklistType;
  /** A car the driver can't change here: a handover's, an invoice's, or the Pre-Ride's on a Post-Ride report. */
  fixedCar?: ReportCar;
  hasSavedExterior: boolean;
  /** The car of the saved report. */
  savedCar?: ReportCar;
  savedConfirmed?: boolean | null;
  trackerId?: string;
  userId?: string;
}) => {
  const toast = useToast();
  const canChange = checklistType === "PRE_TRIP" && !fixedCar;
  const query = useReportVehicles(trackerId, { enabled: canChange });
  const setVehicle = useSetReportVehicle();
  const pickKey = userId ? `report-car:${userId}:${trackerId ?? toLagosDate(new Date())}` : undefined;
  // The choice saved on this phone, and which report it was read for.
  const [pick, setPick] = useState<{ car?: ReportCar; key?: string }>({});
  const [confirmedId, setConfirmedId] = useState<string>();

  useEffect(() => {
    const saved = pickKey ? storage.getJSON<ReportCar>(pickKey) : null;
    setPick({ car: saved?.id ? saved : undefined, key: pickKey });
  }, [pickKey]);

  const offered = canChange ? (query.data?.vehicles ?? []).map(toReportCar) : [];
  const hasSavedCar = hasSavedExterior && Boolean(savedCar?.id);
  const isPickRead = pick.key === pickKey;
  const car = fixedCar ?? (hasSavedCar ? savedCar : canChange && isPickRead ? pick.car : undefined);

  const save = async (vehicleId: string) => {
    try {
      await setVehicle.mutateAsync({ checklistType, trackerId: trackerId ?? "", vehicleId });
      return true;
    } catch (error) {
      toast.error("Couldn't save the car", getApiErrorMessage(error) ?? "Please try again.");
      return false;
    }
  };

  return {
    /** The driver's other cars today. */
    alternatives: offered.filter((option) => option.id !== car?.id),
    canChange,
    car,
    /** "This is the right car." Kept on the phone until the exterior is sent. */
    confirm: async () => {
      if (!car?.id) return;
      if (hasSavedExterior && trackerId) await save(car.id);
      else setConfirmedId(car.id);
    },
    confirmed: hasSavedExterior ? Boolean(savedConfirmed) : Boolean(car?.id) && confirmedId === car?.id,
    isError: canChange && !car && query.isError,
    isLoading: canChange && !car && (query.isLoading || !isPickRead),
    /** The driver's earlier answer has been looked up, so no car means they haven't said yet. */
    isReady: isPickRead,
    isSaving: setVehicle.isPending,
    /** The cars on the driver's trips today, then their assigned car. */
    options: offered,
    refetch: query.refetch,
    /** "I'm driving this car." Resolves to false if it couldn't be saved. */
    select: async (choice: ReportCar) => {
      if (!choice.id) return false;
      if (choice.id === car?.id) return true;
      if (hasSavedCar && trackerId) return save(choice.id);
      if (pickKey) storage.setJSON(pickKey, choice);
      setPick({ car: choice, key: pickKey });
      return true;
    },
  };
};
