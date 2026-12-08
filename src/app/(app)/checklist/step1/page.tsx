"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle } from "lucide-react";

import { ChecklistSectionTitle, ChecklistShell } from "@/components/checklist/ChecklistShell";
import { VehicleCard } from "@/components/checklist/VehicleCard";
import { useAssignedVehicle, usePreRideChecklistSummary } from "@/lib/api/hooks/usePreRideChecklist";
import { useHandover } from "@/lib/api/hooks/useHandovers";
import { useChecklistHandoverId } from "@/lib/handover/handoverChecklist";
import { useCurrentUser } from "@/lib/api/hooks/useUsers";
import type { ChecklistVehicleSelection } from "@/lib/utils/checklistVehicleSelection";
import {
  getChecklistStepRoute,
  getGuardedChecklistStepRoute,
  getPreRideStarterStepRoute,
} from "@/lib/utils/checklistNavigation";
import { PRE_RIDE_STEP_LOCK_ENABLED } from "@/lib/utils/checklistNavigation";
import { readChecklistVehicleSelection } from "@/lib/utils/checklistVehicleSelection";

export default function ChecklistStep1Page() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTrackerId = searchParams.get("trackerId")?.trim() || undefined;
  const currentUserQuery = useCurrentUser();
  const handoverId = useChecklistHandoverId();
  const handoverQuery = useHandover(handoverId);
  // A handover report is for the car being taken over, not the driver's usual one.
  const handoverVehicle = handoverQuery.data?.incomingVehicle ?? handoverQuery.data?.outgoingVehicle;
  const [vehicleSelection, setVehicleSelection] = useState<ChecklistVehicleSelection>();
  const checklistSummaryQuery = usePreRideChecklistSummary(activeTrackerId, { enabled: Boolean(activeTrackerId) });
  const checklistSummary = checklistSummaryQuery.data?.data;
  const selectedVehicle = activeTrackerId ? undefined : vehicleSelection?.vehicle;
  // The assigned vehicle is fetched live so a just-assigned vehicle shows at once.
  const assignedVehicleQuery = useAssignedVehicle();
  const assignedVehicle = assignedVehicleQuery.data ?? undefined;
  const summaryVehicle = checklistSummary?.vehicleInfo;
  const vehicleName = handoverId
    ? handoverVehicle?.name?.trim()
    : summaryVehicle?.vehicleName?.trim() || selectedVehicle?.name || assignedVehicle?.name;
  const vehicleIdentifier = handoverId
    ? handoverVehicle?.plate?.trim()
    : summaryVehicle?.vehicleIdentifier?.trim() || selectedVehicle?.identifier || assignedVehicle?.identifier;
  const vehicleImage = handoverId ? undefined :
    (activeTrackerId ? summaryVehicle?.vehicleImageUrl?.trim() : undefined) ||
    selectedVehicle?.imageUrl ||
    assignedVehicle?.imageUrl ||
    undefined;
  const hasVehicle = Boolean(vehicleName || vehicleIdentifier);
  const vehicleQuery = handoverId ? handoverQuery : assignedVehicleQuery;
  const isLoadingVehicle = !hasVehicle && vehicleQuery.isLoading;
  const hasVehicleError = !hasVehicle && vehicleQuery.isError;
  const isVehicleMissing = !hasVehicle && !isLoadingVehicle && !hasVehicleError;
  const hasChecklistSummary = Boolean(checklistSummary);
  const isCheckingProgress = Boolean(activeTrackerId) && !hasChecklistSummary && checklistSummaryQuery.isFetching;

  useEffect(() => {
    setVehicleSelection(readChecklistVehicleSelection(currentUserQuery.data?.data.userId));
  }, [currentUserQuery.data?.data.userId]);

  return (
    <ChecklistShell
      currentStep={1}
      allowForward={!PRE_RIDE_STEP_LOCK_ENABLED}
      title="Pre Ride Pilot Report"
      onStepPress={(step) => {
        if (!hasVehicle && step > 1) return;
        if (activeTrackerId) {
          router.replace(
            getGuardedChecklistStepRoute({ flow: "preRide", requestedStep: step, summary: checklistSummary, trackerId: activeTrackerId }),
          );
          return;
        }
        router.replace(getPreRideStarterStepRoute(PRE_RIDE_STEP_LOCK_ENABLED ? Math.min(step, 2) : step, handoverId));
      }}
      footer={{
        children: isCheckingProgress
          ? "Checking progress..."
          : hasVehicleError
            ? "Retry vehicle check"
            : isVehicleMissing
              ? "No vehicle assigned"
              : checklistSummaryQuery.isError
                ? "Retry progress check"
                : "Next",
        loading: isCheckingProgress || isLoadingVehicle,
        disabled:
          isCheckingProgress ||
          isLoadingVehicle ||
          isVehicleMissing ||
          (Boolean(activeTrackerId) && !hasChecklistSummary && !checklistSummaryQuery.isError),
        onClick: () => {
          if (hasVehicleError) {
            void vehicleQuery.refetch();
            return;
          }
          if (!hasVehicle) return;
          if (activeTrackerId && checklistSummaryQuery.isError) {
            void checklistSummaryQuery.refetch();
            return;
          }
          if (activeTrackerId && checklistSummary) {
            // Resuming always lands on the exterior step so photos stay reviewable.
            router.push(getChecklistStepRoute("preRide", activeTrackerId, 2));
            return;
          }
          router.push(getPreRideStarterStepRoute(2, handoverId));
        },
      }}
    >
      <ChecklistSectionTitle>{handoverId ? "Handover Vehicle" : "Assigned Vehicle"}</ChecklistSectionTitle>
      {hasVehicle ? (
        <VehicleCard
          model={vehicleName ?? vehicleIdentifier ?? ""}
          plate={vehicleName ? (vehicleIdentifier ?? "") : ""}
          imageUri={vehicleImage}
          statusText={selectedVehicle ? "Selected from booking invoice" : undefined}
        />
      ) : isLoadingVehicle ? (
        <p className="text-footnote text-text-3">Checking your assigned vehicle...</p>
      ) : (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-danger" />
            <div>
              <p className="text-callout font-semibold text-text">
                {hasVehicleError ? "Couldn't check your vehicle" : "No vehicle assigned"}
              </p>
              <p className="text-footnote mt-1 text-text-2">
                {hasVehicleError
                  ? "Check your connection and retry. You can't continue until your vehicle is confirmed."
                  : "You can't start a Pilot Report without an assigned vehicle. Contact your dispatcher, or start a trip with a booking invoice."}
              </p>
            </div>
          </div>
        </div>
      )}
    </ChecklistShell>
  );
}
