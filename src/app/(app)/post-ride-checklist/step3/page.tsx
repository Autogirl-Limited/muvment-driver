"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { ChecklistSectionTitle, ChecklistShell } from "@/components/checklist/ChecklistShell";
import { CarCheckCard } from "@/components/checklist/CarCheckCard";
import { AskSupportSheet, type AskSupportIssue } from "@/components/checklist/AskSupportSheet";
import { DashboardReadingNote } from "@/components/checklist/AiPhotoNotes";
import {
  DashboardAnalysisNotice,
  FeatureChips,
  isMetadataValid,
  ReadingsFields,
} from "@/components/checklist/InteriorStep";
import { PhotoUploadCard } from "@/components/checklist/PhotoUploadCard";
import { BackButton } from "@/components/ui/BackButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { NavBar, Screen } from "@/components/ui/Screen";
import { useDashboardReadingFlow } from "@/hooks/useDashboardReadingFlow";
import { carLabel, hasOtherCarPhoto, plateCarOf, useReportCar } from "@/hooks/useReportCar";
import { useStepGate } from "@/hooks/useStepGate";
import { useConditionReport } from "@/lib/api/hooks/useChecklistAi";
import { parseNumericInput } from "@/lib/utils/numericInput";
import { formatOdometer, isOdometerOffForCar } from "@/lib/utils/odometer";
import { clearPhotoDraft, usePhotoSlots } from "@/hooks/usePhotoSlot";
import { getApiErrorMessage, isChecklistStepConflictError } from "@/lib/api/errors";
import {
  submittedImagesFor,
  usePostRideChecklistAggregate,
  useSubmitInteriorChecklist,
  useSubmittedChecklistPhotos,
  useUpdateInteriorMetadata,
  useVehicleFeatures,
} from "@/lib/api/hooks/usePreRideChecklist";
import type { InteriorUploadImage } from "@/lib/api/types";
import { getChecklistStepRoute, getGuardedChecklistStepRoute } from "@/lib/utils/checklistNavigation";
import { POST_RIDE_STEP_LOCK_ENABLED } from "@/lib/utils/checklistNavigation";
import { isChecklistPhotoUploaded, pickSubmittedImages, toChecklistUploadedPhoto } from "@/lib/utils/checklistPhotos";
import { isChargerFeature } from "@/lib/utils/checklistVehicleFeatures";
import { usePersistentIdempotencyKey } from "@/lib/utils/persistentIdempotencyKey";
import { useToast } from "@/providers/ToastProvider";

type InteriorKey = "dashboard" | "driverSide" | "passengerSide" | "rearSeats" | "boot" | "accessories";

const INTERIOR_KEYS: readonly InteriorKey[] = ["dashboard", "driverSide", "passengerSide", "rearSeats", "boot", "accessories"];
const PHOTO_KEYS = ["dashboard", "driverSide", "passengerSide", "rearSeats", "boot"] as const;
const INTERIOR_IMAGE_TYPES: Record<InteriorKey, InteriorUploadImage> = {
  boot: "BOOT",
  dashboard: "DASHBOARD",
  driverSide: "DRIVER_SIDE",
  passengerSide: "PASSENGER",
  rearSeats: "REAR_SEATS",
  accessories: "ACCESSORIES",
};
const INTERIOR_LABELS: Record<(typeof PHOTO_KEYS)[number], { title: string; subtitle: string }> = {
  dashboard: { title: "Dashboard", subtitle: "Required: show the odometer and fuel gauge clearly" },
  driverSide: { title: "Driver Side", subtitle: "Optional photo of the seat, door, and floor" },
  passengerSide: { title: "Passenger Side", subtitle: "Optional photo of the seat, floor, and glove box" },
  rearSeats: { title: "Rear Seats", subtitle: "Optional photo of the rear seats and floor" },
  boot: { title: "Boot/Trunk", subtitle: "Optional photo of the trunk and spare tire area" },
};

export default function PostRideStep3Page() {
  const router = useRouter();
  // "Ask support" on a photo the app couldn't use: sends the photo and message to the Help chat.
  const [askIssue, setAskIssue] = useState<AskSupportIssue | null>(null);
  const toast = useToast();
  const activeTrackerId = useSearchParams().get("trackerId")?.trim() ?? "";
  const aggregateQuery = usePostRideChecklistAggregate(activeTrackerId);
  const submitInteriorChecklist = useSubmitInteriorChecklist();
  const updateInteriorMetadata = useUpdateInteriorMetadata();
  // The full accessories catalogue, same as the mobile app.
  const vehicleFeaturesQuery = useVehicleFeatures(undefined, { category: "PRIMARY" });
  const aggregate = aggregateQuery.data?.data;
  const savedInteriorSummary = aggregate?.postTripSummary?.interiorPhotos;
  const savedMetadata = savedInteriorSummary?.metadata ?? aggregate?.postTripSummary?.vehicleMetadata;
  const hasSavedInteriorSubmission = savedInteriorSummary?.valid === true;
  const idempotencyKey = usePersistentIdempotencyKey(`post-trip-interior-${activeTrackerId}`);
  const slots = usePhotoSlots(INTERIOR_KEYS, activeTrackerId ? `post-interior:${activeTrackerId}` : undefined);
  const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>([]);
  const vehicleFeatures = (vehicleFeaturesQuery.data?.data ?? []).filter((feature) => feature.category !== "SAFETY_EQUIPMENT");
  const selectedCharger = vehicleFeatures.find(
    (feature) => selectedFeatureIds.includes(feature.id) && isChargerFeature(feature),
  );

  // Saved on another phone (or this one lost its copy): show what was submitted.
  const submittedQuery = useSubmittedChecklistPhotos(activeTrackerId || undefined, { enabled: hasSavedInteriorSubmission });
  const { restore: restoreSlots } = slots;
  useEffect(() => {
    const images = submittedImagesFor(submittedQuery.data, "INTERIOR", "POST_TRIP");
    if (images.length === 0) return;
    restoreSlots(pickSubmittedImages(images, INTERIOR_IMAGE_TYPES));
    const featureId = images.find((image) => image.type === "ACCESSORIES" && image.publicId)?.publicId;
    if (featureId) setSelectedFeatureIds((prev) => (prev.length > 0 ? prev : [featureId]));
  }, [restoreSlots, submittedQuery.data]);

  const stepGate = useStepGate({
    aggregate: aggregate,
    flow: "postRide",
    isError: aggregateQuery.isError,
    isFetching: aggregateQuery.isFetching,
    onRecheck: () => void aggregateQuery.refetch(),
    step: 3,
    trackerId: activeTrackerId,
  });

  const dashboardPhoto = slots.photos.dashboard;
  const hasDashboardUploaded = isChecklistPhotoUploaded(dashboardPhoto);
  const requiredPhotos = PHOTO_KEYS.map((key) => slots.photos[key]);
  const readings = useDashboardReadingFlow({
    checklistType: "POST_TRIP",
    dashboardUploading: dashboardPhoto.status === "uploading",
    // A dashboard shown from the server was already read: it must not start a new reading.
    dashboardUrl: isChecklistPhotoUploaded(dashboardPhoto) && !slots.isRestored(dashboardPhoto) ? dashboardPhoto.fileUrl : undefined,
    hasSavedSubmission: hasSavedInteriorSubmission,
    savedMetadata,
    trackerId: activeTrackerId || undefined,
  });
  const odometerKM = readings.odometerKm;
  const fuelLevelInPercentage = parseNumericInput(readings.fuelLevel);
  const hasValidMetadata = isMetadataValid(odometerKM, fuelLevelInPercentage);
  // A Post-Ride report is about its Pre-Ride's car, so it can only be confirmed here.
  const summaryVehicle = aggregate?.preTripSummary?.vehicleInfo;
  const reportCar = useReportCar({
    checklistType: "POST_TRIP",
    fixedCar: summaryVehicle && {
      id: summaryVehicle.vehicleId,
      identifier: summaryVehicle.vehicleIdentifier,
      name: summaryVehicle.vehicleName,
    },
    hasSavedExterior: aggregate?.postTripSummary?.exteriorPhotos?.valid === true,
    savedConfirmed: aggregate?.postTripSummary?.vehicleConfirmed,
    trackerId: activeTrackerId || undefined,
  });
  const { car } = reportCar;
  const conditionReport = useConditionReport(activeTrackerId || undefined, "POST_TRIP").data;
  // The mileage (or an exterior photo checked after step 2) belongs to another car, as far as we can tell.
  const lastOdometerKm = readings.reading?.previousOdometerKm;
  const isOdometerOff = !readings.isReadingPending && isOdometerOffForCar(readings.reading, odometerKM, car?.id);
  const needsCarCheck =
    Boolean(car) && !reportCar.confirmed && (isOdometerOff || hasOtherCarPhoto(conditionReport?.sides, car?.id));
  const plateCar = plateCarOf(conditionReport?.sides, car?.id);
  const carCheckMessage =
    isOdometerOff && typeof lastOdometerKm === "number" && odometerKM !== undefined
      ? `This car had ${formatOdometer(lastOdometerKm, readings.odometerUnit)} last time. Now you have ${formatOdometer(odometerKM, readings.odometerUnit)}. If the number is wrong, correct it above.`
      : plateCar
        ? `The number plate in your photo is ${plateCar.identifier}. Your morning report was for ${car?.identifier}.`
        : "Your photos look like another car.";
  const isSubmitting = submitInteriorChecklist.isPending || updateInteriorMetadata.isPending;
  const isNextEnabled =
    Boolean(activeTrackerId) &&
    Boolean(aggregate) &&
    (hasSavedInteriorSubmission || hasDashboardUploaded) &&
    hasValidMetadata &&
    !readings.isReadingPending &&
    !needsCarCheck &&
    !reportCar.isSaving &&
    !slots.hasPendingUpload &&
    !requiredPhotos.some((photo) => photo.status === "failed") &&
    !isSubmitting;

  /** Saves the interior photos (once) and the readings as shown, then moves on. */
  const handleNext = async () => {
    if (!activeTrackerId) return;
    if (!hasSavedInteriorSubmission && !hasDashboardUploaded) {
      toast.error("Dashboard photo needed", "Take the dashboard photo first.");
      return;
    }
    if (!isNextEnabled || odometerKM === undefined || fuelLevelInPercentage === undefined) return;

    try {
      if (!hasSavedInteriorSubmission) {
        const accessoryPhoto = slots.photos.accessories;
        const accessoryUploadPhoto =
          isChecklistPhotoUploaded(accessoryPhoto) && selectedCharger
            ? { ...toChecklistUploadedPhoto(accessoryPhoto), interiorUploadImage: "ACCESSORIES" as const, publicCloudID: selectedCharger.id }
            : undefined;

        try {
          await submitInteriorChecklist.mutateAsync({
            idempotencyKey,
            payload: {
              checklistTrackerId: activeTrackerId,
              checklistType: "POST_TRIP",
              uploadPhotos: [
                ...PHOTO_KEYS.filter((key) => isChecklistPhotoUploaded(slots.photos[key])).map((key) => ({
                  ...toChecklistUploadedPhoto(slots.photos[key]),
                  interiorUploadImage: INTERIOR_IMAGE_TYPES[key],
                })),
                ...(accessoryUploadPhoto ? [accessoryUploadPhoto] : []),
              ],
            },
            trackerId: activeTrackerId,
          });
        } catch (error) {
          // Already saved (a retry after a dropped response): carry on.
          if (!isChecklistStepConflictError(error)) throw error;
        }
      }

      await updateInteriorMetadata.mutateAsync({
        payload: { checklistTrackerId: activeTrackerId, checklistType: "POST_TRIP", fuelLevelInPercentage, odometerKM },
        trackerId: activeTrackerId,
      });
      clearPhotoDraft(`post-interior:${activeTrackerId}`);
      router.push(getChecklistStepRoute("postRide", activeTrackerId, 4));
    } catch (error) {
      toast.error("Couldn't save the interior", getApiErrorMessage(error) ?? "Please try again.");
    }
  };

  if (!activeTrackerId) {
    return (
      <Screen>
        <NavBar left={<BackButton href="/home" />} />
        <EmptyState title="Report unavailable" description="Missing checklist tracker. Please open the report from Home." />
      </Screen>
    );
  }

  return (
    <ChecklistShell
      currentStep={3}
      allowForward={!POST_RIDE_STEP_LOCK_ENABLED}
      stepLabels={["Car", "Exterior", "Interior", "Submit"]}
      title="Interior Photos"
      banner="Capture the dashboard clearly. We read the odometer and fuel level for you; check them, then confirm."
      onStepPress={(step) =>
        router.replace(getGuardedChecklistStepRoute({ aggregate, flow: "postRide", requestedStep: step, trackerId: activeTrackerId }))
      }
      footer={{
        children: aggregateQuery.isError
          ? "Retry progress check"
          : isSubmitting
            ? "Saving..."
            : readings.isReadingPending
              ? "Reading dashboard..."
              : "Confirm readings",
        loading: isSubmitting || readings.isReadingPending,
        disabled: stepGate.blocked || (!isNextEnabled && !aggregateQuery.isError),
        onClick: () => {
          if (aggregateQuery.isError) {
            void aggregateQuery.refetch();
            return;
          }
          void handleNext();
        },
      }}
    >
      {stepGate.notice}
      {PHOTO_KEYS.map((key) => (
        <PhotoUploadCard
          key={key}
          title={INTERIOR_LABELS[key].title}
          subtitle={slots.subtitleFor(key, INTERIOR_LABELS[key].subtitle)}
          imageUri={slots.photos[key].localUri}
          uploading={slots.photos[key].status === "uploading"}
          failed={slots.photos[key].status === "failed"}
          onClick={() => void slots.capture({ key, label: `post-interior-${INTERIOR_IMAGE_TYPES[key]}`, entityId: activeTrackerId })}
          onRemove={() => void slots.remove(key)}
        />
      ))}

      {vehicleFeatures.length > 0 && (
        <>
          <ChecklistSectionTitle className="mt-2">Vehicle Features</ChecklistSectionTitle>
          <p className="text-footnote mb-3 text-text-3">Select everything available in the car.</p>
          <FeatureChips
            features={vehicleFeatures}
            selectedIds={selectedFeatureIds}
            onToggle={(id) =>
              setSelectedFeatureIds((current) =>
                current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
              )
            }
          />
          {selectedCharger && (
            <>
              <ChecklistSectionTitle className="mt-4">Car Charger Photo</ChecklistSectionTitle>
              <PhotoUploadCard
                title="Car Charger"
                subtitle={slots.subtitleFor("accessories", "Take a clear photo of the charger")}
                imageUri={slots.photos.accessories.localUri}
                uploading={slots.photos.accessories.status === "uploading"}
                failed={slots.photos.accessories.status === "failed"}
                onClick={() =>
                  void slots.capture({ key: "accessories", label: "post-interior-ACCESSORIES", entityId: activeTrackerId })
                }
                onRemove={() => void slots.remove("accessories")}
              />
            </>
          )}
        </>
      )}

      <DashboardAnalysisNotice
        analyzing={readings.isReadingPending}
        failed={readings.failed}
        manual={false}
        slow={readings.slow}
        onManual={readings.takeOver}
        onRetry={readings.retry}
      />

      <ChecklistSectionTitle className="mt-2">Vehicle Readings</ChecklistSectionTitle>
      <ReadingsFields
        odometer={readings.odometer}
        odometerKm={readings.odometerKm}
        odometerUnit={readings.odometerUnit}
        fuelLevel={readings.fuelLevel}
        onOdometerChange={readings.setOdometer}
        onOdometerUnitChange={readings.setOdometerUnit}
        onFuelLevelChange={readings.setFuelLevel}
      />
      {needsCarCheck && car && (
        <CarCheckCard
          car={car}
          message={carCheckMessage}
          onAskSupport={() =>
            setAskIssue({
              appMessage: `${carLabel(car)}: ${carCheckMessage}`,
              checklistType: "POST_TRIP",
              imageUrl: readings.reading?.imageUrl,
              stepLabel: "Car check",
            })
          }
          onConfirm={() => void reportCar.confirm()}
          saving={reportCar.isSaving}
        />
      )}
      {(hasDashboardUploaded || hasSavedInteriorSubmission) && (
        <DashboardReadingNote trackerId={activeTrackerId || undefined} checklistType="POST_TRIP" onAskSupport={setAskIssue} />
      )}
      <AskSupportSheet issue={askIssue} onClose={() => setAskIssue(null)} />
    </ChecklistShell>
  );
}
