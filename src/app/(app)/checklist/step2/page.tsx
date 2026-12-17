"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { ChecklistSectionTitle, ChecklistShell } from "@/components/checklist/ChecklistShell";
import { AskSupportSheet, type AskSupportIssue } from "@/components/checklist/AskSupportSheet";
import { CarCheckCard } from "@/components/checklist/CarCheckCard";
import { CarStrip } from "@/components/checklist/CarStrip";
import { PhotoInsightNote, SidePhotoCheck } from "@/components/checklist/AiPhotoNotes";
import { PhotoStepper, toShotTileState, type PhotoStep } from "@/components/checklist/PhotoStepper";
import { PhotoUploadCard } from "@/components/checklist/PhotoUploadCard";
import { carLabel, hasOtherCarPhoto, plateCarOf, useReportCar } from "@/hooks/useReportCar";
import { useStepGate } from "@/hooks/useStepGate";
import { usePhotoChecks, useStartPhotoCheck } from "@/lib/api/hooks/useChecklistAi";
import { clearPhotoDraft, usePhotoList, usePhotoSlots } from "@/hooks/usePhotoSlot";
import { getApiErrorMessage, isChecklistStepConflictError } from "@/lib/api/errors";
import {
  submittedImagesFor,
  usePreRideChecklistSummary,
  useSubmitExteriorChecklist,
  useSubmittedChecklistPhotos,
  useTodayChecklist,
} from "@/lib/api/hooks/usePreRideChecklist";
import { useHandover } from "@/lib/api/hooks/useHandovers";
import { useCurrentUser } from "@/lib/api/hooks/useUsers";
import type { ExteriorSide, ExteriorUploadImage } from "@/lib/api/types";
import {
  getChecklistStepRoute,
  getGuardedChecklistStepRoute,
  getCarChangeRoute,
  getPreRideStarterStepRoute,
} from "@/lib/utils/checklistNavigation";
import { PRE_RIDE_STEP_LOCK_ENABLED } from "@/lib/utils/checklistNavigation";
import { isChecklistPhotoUploaded, pickSubmittedImages, toChecklistUploadedPhoto } from "@/lib/utils/checklistPhotos";
import type { ChecklistVehicleSelection } from "@/lib/utils/checklistVehicleSelection";
import { readChecklistVehicleSelection } from "@/lib/utils/checklistVehicleSelection";
import { handoverExteriorFields, rememberHandoverTracker, useChecklistHandoverId } from "@/lib/handover/handoverChecklist";
import { getNewPreRideScope } from "@/lib/utils/pendingInvoiceReport";
import { usePersistentIdempotencyKey } from "@/lib/utils/persistentIdempotencyKey";
import { useToast } from "@/providers/ToastProvider";

type RequiredKey = "right" | "left" | "front" | "back";

const REQUIRED_KEYS: readonly RequiredKey[] = ["right", "left", "front", "back"];
const REQUIRED_IMAGE_TYPES: Record<RequiredKey, ExteriorUploadImage> = {
  back: "BACK",
  front: "FRONT",
  left: "LEFT_SIDE",
  right: "RIGHT_SIDE",
};
const REQUIRED_LABELS: Record<RequiredKey, { title: string; subtitle: string }> = {
  right: { title: "Right Side", subtitle: "Right Side: Full side including wheels" },
  left: { title: "Left Side", subtitle: "Left Side: Full side including wheels" },
  front: { title: "Front", subtitle: "Front: Clear view of grille and bumper" },
  back: { title: "Back", subtitle: "Back: Including taillights, bumper & plate" },
};

export default function ChecklistStep2Page() {
  const router = useRouter();
  // "Ask support" on a photo the app couldn't use: sends the photo and message to the Help chat.
  const [askIssue, setAskIssue] = useState<AskSupportIssue | null>(null);
  const toast = useToast();
  const searchParams = useSearchParams();
  const activeTrackerId = searchParams.get("trackerId")?.trim() ?? "";
  const currentUserQuery = useCurrentUser();
  const currentUserId = currentUserQuery.data?.data.userId?.trim() ?? "";
  const handoverId = useChecklistHandoverId();
  const handoverQuery = useHandover(handoverId);
  const handoverVehicle = handoverQuery.data?.incomingVehicle ?? handoverQuery.data?.outgoingVehicle;
  // undefined until read, null when the driver picked no invoice vehicle.
  const [vehicleSelection, setVehicleSelection] = useState<ChecklistVehicleSelection | null>();
  // Empty until the saved pick is read, so photos are never filed under the wrong report.
  const newChecklistScope = handoverId
    ? `handover-${handoverId}`
    : currentUserId && vehicleSelection !== undefined
      ? getNewPreRideScope(currentUserId, vehicleSelection)
      : "";
  const idempotencyKey = usePersistentIdempotencyKey(
    activeTrackerId
      ? `pre-ride-exterior-${activeTrackerId}`
      : newChecklistScope
        ? `pre-ride-exterior-${newChecklistScope}`
        : "",
  );
  const submitExteriorChecklist = useSubmitExteriorChecklist();
  const todayChecklistQuery = useTodayChecklist();
  const checklistSummaryQuery = usePreRideChecklistSummary(activeTrackerId);
  const checklistSummary = checklistSummaryQuery.data?.data;
  const todayChecklistState = todayChecklistQuery.data?.data.state ?? todayChecklistQuery.data?.data.status;
  const canAccessChecklist = Boolean(activeTrackerId || handoverId || todayChecklistState === "NOT_STARTED");
  const hasSavedExteriorChecklist = Boolean(checklistSummary?.exteriorPhotos?.valid);
  const [current, setCurrent] = useState(0);
  const draftScope = activeTrackerId || newChecklistScope;
  const required = usePhotoSlots(REQUIRED_KEYS, draftScope ? `exterior:${draftScope}` : undefined);
  const damage = usePhotoList(3, draftScope ? `exterior-damage:${draftScope}` : undefined);

  const invoiceVehicle = activeTrackerId ? undefined : vehicleSelection?.vehicle;
  const summaryVehicle = checklistSummary?.vehicleInfo;
  const reportCar = useReportCar({
    checklistType: "PRE_TRIP",
    fixedCar: handoverId
      ? { id: handoverVehicle?.id, identifier: handoverVehicle?.plate ?? undefined, name: handoverVehicle?.name ?? undefined }
      : invoiceVehicle && { ...invoiceVehicle, imageUrl: invoiceVehicle.imageUrl ?? undefined },
    hasSavedExterior: hasSavedExteriorChecklist,
    savedCar: summaryVehicle && {
      id: summaryVehicle.vehicleId,
      identifier: summaryVehicle.vehicleIdentifier,
      name: summaryVehicle.vehicleName,
    },
    savedConfirmed: summaryVehicle?.confirmed,
    trackerId: activeTrackerId || undefined,
    userId: currentUserId,
  });
  const { car } = reportCar;
  const photoChecks = usePhotoChecks(
    required.list.flatMap((photo) => (isChecklistPhotoUploaded(photo) && photo.fileUrl ? [photo.fileUrl] : [])),
  );
  const startPhotoCheck = useStartPhotoCheck();
  // The photos look like another car: the driver says which one before sending them.
  const needsCarCheck = Boolean(car) && !reportCar.confirmed && hasOtherCarPhoto(photoChecks, car?.id);

  const plateCar = plateCarOf(photoChecks, car?.id);
  // The car in the photo's plate first: it is most likely the right one.
  const otherCars = [
    ...(plateCar ? [plateCar] : []),
    ...reportCar.alternatives.filter((option) => option.id !== plateCar?.id),
  ];
  const openCarChange = (find?: boolean) =>
    router.push(invoiceVehicle ? "/checklist/invoice" : getCarChangeRoute(activeTrackerId, find));

  // The driver changed the car: compare the photos already taken with the new one.
  const recheckedPhotos = useRef(new Set<string>());
  const { mutate: startCheck } = startPhotoCheck;
  useEffect(() => {
    photoChecks.forEach((check) => {
      const checkKey = `${check.imageUrl}:${car?.id}`;
      if (!car?.id || !check.vehicleId || check.vehicleId === car.id || recheckedPhotos.current.has(checkKey)) return;
      recheckedPhotos.current.add(checkKey);
      startCheck({
        checklistTrackerId: activeTrackerId || undefined,
        checklistType: "PRE_TRIP",
        imageUrl: check.imageUrl,
        side: check.side,
        vehicleId: car.id,
      });
    });
  }, [activeTrackerId, car?.id, photoChecks, startCheck]);

  // Saved on another phone (or this one lost its copy): show what was submitted.
  const submittedQuery = useSubmittedChecklistPhotos(activeTrackerId || undefined, { enabled: hasSavedExteriorChecklist });
  const { restore: restoreRequired } = required;
  const { restore: restoreDamage } = damage;
  useEffect(() => {
    const images = submittedImagesFor(submittedQuery.data, "EXTERIOR", "PRE_TRIP");
    if (images.length === 0) return;
    restoreRequired(pickSubmittedImages(images, REQUIRED_IMAGE_TYPES));
    restoreDamage(images.filter((image) => image.type === "DAMAGE"));
  }, [restoreDamage, restoreRequired, submittedQuery.data]);

  const stepOrder: Array<RequiredKey | "damage"> = [...REQUIRED_KEYS, "damage"];
  const photoSteps: PhotoStep[] = [
    ...REQUIRED_KEYS.map((key) => ({
      key,
      label: REQUIRED_LABELS[key].title.replace(" Side", ""),
      state: toShotTileState(required.photos[key].status, hasSavedExteriorChecklist),
    })),
    {
      key: "damage",
      label: "Damage",
      optional: true,
      state: damage.photos.some(isChecklistPhotoUploaded) ? ("uploaded" as const) : damage.hasFailedUpload ? ("failed" as const) : ("empty" as const),
    },
  ];
  const isDamageStep = current === stepOrder.length - 1;

  useEffect(() => {
    if (currentUserId) setVehicleSelection(readChecklistVehicleSelection(currentUserId) ?? null);
  }, [currentUserId]);

  // A report needs a car the driver has said is theirs: step 1 asks.
  const isCarMissing = !car && reportCar.isReady;
  useEffect(() => {
    if (handoverId || !currentUserId || vehicleSelection === undefined || !isCarMissing) return;
    if (activeTrackerId && (!checklistSummary || hasSavedExteriorChecklist)) return;
    router.replace(activeTrackerId ? getChecklistStepRoute("preRide", activeTrackerId, 1) : getPreRideStarterStepRoute(1));
  }, [activeTrackerId, checklistSummary, currentUserId, handoverId, hasSavedExteriorChecklist, isCarMissing, router, vehicleSelection]);

  const stepGate = useStepGate({
    summary: checklistSummary,
    flow: "preRide",
    isError: checklistSummaryQuery.isError,
    isFetching: checklistSummaryQuery.isFetching,
    onRecheck: () => void checklistSummaryQuery.refetch(),
    step: 2,
    trackerId: activeTrackerId,
  });

  // Photos kept from an earlier try (the step was never saved) come back all at
  // once: open on the last screen so one tap sends them, instead of walking
  // through every photo again. Only on arrival, never mid-way through a fresh run.
  const resumedAtEnd = useRef(false);
  useEffect(() => {
    if (resumedAtEnd.current || hasSavedExteriorChecklist || current !== 0 || !required.list.every(isChecklistPhotoUploaded)) return;
    resumedAtEnd.current = true;
    setCurrent(stepOrder.length - 1);
  }, [current, hasSavedExteriorChecklist, required.list, stepOrder.length]);

  const requiredList = required.list;
  const hasPendingUpload = required.hasPendingUpload || damage.hasPendingUpload;
  const hasFailedUpload = required.hasFailedUpload || damage.hasFailedUpload;
  const isSubmitting = submitExteriorChecklist.isPending;
  const isNextEnabled =
    (hasSavedExteriorChecklist || requiredList.every(isChecklistPhotoUploaded)) &&
    canAccessChecklist &&
    Boolean(activeTrackerId || newChecklistScope) &&
    (!activeTrackerId || Boolean(checklistSummary)) &&
    !hasPendingUpload &&
    !hasFailedUpload &&
    !needsCarCheck &&
    !reportCar.isSaving &&
    (Boolean(car) || Boolean(handoverId) || hasSavedExteriorChecklist) &&
    !isSubmitting;

  const recoverFromConflict = async () => {
    if (handoverId) {
      const found = (await handoverQuery.refetch()).data?.incomingChecklist?.trackerId;
      if (!found || activeTrackerId) return false;
      rememberHandoverTracker(found, handoverId);
      router.replace(getChecklistStepRoute("preRide", found, 2));
      return true;
    }

    const result = await todayChecklistQuery.refetch();
    const recovered = result.data?.data;
    const recoveredTrackerId = activeTrackerId || recovered?.checklistTrackerId?.trim();

    if (!recoveredTrackerId || recovered?.preTripSummary?.exteriorPhotos?.valid !== true) {
      return false;
    }

    toast.success("Pilot Report recovered", "Continuing from the checklist already started today.");
    router.replace(getChecklistStepRoute("preRide", recoveredTrackerId, 3));
    return true;
  };

  const handleNext = async () => {
    if (!canAccessChecklist) {
      if (todayChecklistQuery.isFetching) {
        toast.error("Loading report", "Please wait a moment and try again.");
      } else if (todayChecklistQuery.isError) {
        toast.error("Report unavailable", "We could not verify today's report. Please check your connection and try again.");
      } else {
        toast.error("Report unavailable", "Today's report status has changed. Please reopen it from Home.");
      }
      return;
    }
    if (!isNextEnabled) {
      if (hasPendingUpload) toast.error("Upload in progress", "Wait for photos to finish uploading.");
      else if (hasFailedUpload) toast.error("Photo upload failed", "Retake or retry the failed photos.");
      else if (!hasSavedExteriorChecklist && !requiredList.every(isChecklistPhotoUploaded))
        toast.error("Exterior photos required", "Capture front, back, left, and right before continuing.");
      else if (needsCarCheck) toast.error("Which car is this?", "Tap your car at the top first.");
      else if (activeTrackerId && !checklistSummary && !checklistSummaryQuery.isError)
        toast.error("Loading checklist", "Please wait a moment and try again.");
      else if (!activeTrackerId && !newChecklistScope)
        toast.error(
          "Driver profile unavailable",
          currentUserQuery.isError
            ? "We could not load your profile. Please check your connection and try again."
            : "Please wait a moment and try again.",
        );
      return;
    }

    // Nothing freshly captured: skip straight ahead instead of re-submitting.
    if (
      activeTrackerId &&
      hasSavedExteriorChecklist &&
      !requiredList.some((photo) => isChecklistPhotoUploaded(photo) && !required.isRestored(photo))
    ) {
      router.push(getChecklistStepRoute("preRide", activeTrackerId, 3));
      return;
    }

    const uploadPhotos = [
      ...REQUIRED_KEYS.map((key) => ({
        ...toChecklistUploadedPhoto(required.photos[key]),
        exteriorUploadImage: REQUIRED_IMAGE_TYPES[key],
      })),
      ...damage.photos.filter(isChecklistPhotoUploaded).map((photo) => ({
        ...toChecklistUploadedPhoto(photo),
        exteriorUploadImage: "DAMAGE" as const,
      })),
    ];

    try {
      const response = await submitExteriorChecklist.mutateAsync({
        idempotencyKey,
        idempotencyScopeId: newChecklistScope,
        payload: {
          ...(activeTrackerId ? { checklistTrackerId: activeTrackerId } : {}),
          checklistType: "PRE_TRIP",
          uploadPhotos,
          ...handoverExteriorFields(handoverId),
          ...(!handoverId && car?.id ? { vehicleId: car.id } : {}),
          ...(reportCar.confirmed ? { vehicleConfirmed: true } : {}),
        },
        trackerId: activeTrackerId || undefined,
      });
      const resolvedTrackerId = activeTrackerId || response.data.checklistTrackerId?.trim();

      if (!resolvedTrackerId) {
        throw new Error("Checklist tracker was not returned after exterior upload.");
      }

      if (handoverId) rememberHandoverTracker(resolvedTrackerId, handoverId);
      clearPhotoDraft(draftScope ? `exterior:${draftScope}` : undefined);
      clearPhotoDraft(draftScope ? `exterior-damage:${draftScope}` : undefined);
      router.push(getChecklistStepRoute("preRide", resolvedTrackerId, 3));
    } catch (error) {
      if (isChecklistStepConflictError(error)) {
        try {
          if (await recoverFromConflict()) return;
        } catch {
          // fall through
        }
        // A handover refusal explains itself: show the server's message below.
        if (!handoverId) {
          toast.error(
            "Exterior photos failed",
            "You may have an incomplete checklist already in progress. Check Settings > Checklist History to resume it.",
          );
          return;
        }
      }
      toast.error("Exterior photos failed", getApiErrorMessage(error) ?? "Please try again.");
    }
  };

  return (
    <ChecklistShell
      currentStep={2}
      allowForward={!PRE_RIDE_STEP_LOCK_ENABLED}
      title="Exterior Photos"
      banner="Capture all exterior angles before moving to the interior checklist."
      onStepPress={(step) => {
        if (activeTrackerId) {
          router.replace(
            getGuardedChecklistStepRoute({ flow: "preRide", requestedStep: step, summary: checklistSummary, trackerId: activeTrackerId }),
          );
          return;
        }
        router.replace(getPreRideStarterStepRoute(PRE_RIDE_STEP_LOCK_ENABLED ? Math.min(step, 2) : step, handoverId));
      }}
      footer={{
        children: needsCarCheck
          ? "First, tap your car above"
          : isDamageStep
          ? checklistSummaryQuery.isError && activeTrackerId
            ? "Retry progress check"
            : isSubmitting
              ? "Saving..."
              : "Next"
          : photoSteps[current].state === "uploading"
            ? "Uploading..."
            : "Next Photo",
        loading: isDamageStep ? isSubmitting : photoSteps[current].state === "uploading",
        disabled: stepGate.blocked || needsCarCheck || (!isDamageStep && !["uploaded", "saved"].includes(photoSteps[current].state)),
        onClick: () => {
          if (!isDamageStep) {
            setCurrent((value) => Math.min(value + 1, stepOrder.length - 1));
            return;
          }
          if (checklistSummaryQuery.isError && activeTrackerId) {
            void checklistSummaryQuery.refetch();
            return;
          }
          void handleNext();
        },
      }}
    >
      {stepGate.notice}
      {car && !needsCarCheck && <CarStrip car={car} onChange={handoverId ? undefined : () => openCarChange()} />}
      <PhotoStepper steps={photoSteps} current={current} onSelect={setCurrent} />

      {needsCarCheck && car && (
        <CarCheckCard
          alternatives={handoverId || invoiceVehicle ? [] : otherCars}
          car={car}
          message={
            plateCar
              ? `The number plate in your photo is ${plateCar.identifier}. You said your car is ${car.identifier}.`
              : "Your photos look like another car."
          }
          onAskSupport={() =>
            setAskIssue({
              appMessage: `The photos don't look like ${carLabel(car)}.`,
              checklistType: "PRE_TRIP",
              imageUrl: photoChecks.find((check) => check.outcome === "DIFFERENT_CAR")?.imageUrl,
              stepLabel: "Car check",
            })
          }
          onConfirm={() => void reportCar.confirm()}
          onOtherCar={handoverId ? undefined : () => openCarChange(true)}
          onSelect={(choice) => void reportCar.select(choice)}
          saving={reportCar.isSaving}
        />
      )}

      <div key={stepOrder[current]} className="anim-fade-in mt-5">
        {isDamageStep ? (
          <>
            <ChecklistSectionTitle>Damage Photos (Optional, Up to 3)</ChecklistSectionTitle>
            {damage.photos.map((photo, index) => (
              <PhotoUploadCard
                key={`damage-${index}`}
                title="Additional (Optional)"
                subtitle={damage.subtitleFor(photo, "Up to 3 damage close-ups")}
                imageUri={photo.localUri}
                uploading={photo.status === "uploading"}
                failed={photo.status === "failed"}
                onClick={() => void damage.retake(index, "exterior-damage")}
                onRemove={() => void damage.remove(index)}
                footer={
                  photo.status === "uploaded" ? (
                    <PhotoInsightNote
                      imageUrl={photo.fileUrl}
                      kind="DAMAGE"
                      label="Damage close-up"
                      checklistType="PRE_TRIP"
                      trackerId={activeTrackerId || undefined}
                      stepLabel="Damage photo"
                      onRetake={() => void damage.retake(index, "exterior-damage")}
                      onAskSupport={setAskIssue}
                    />
                  ) : undefined
                }
              />
            ))}
            {damage.photos.length < 3 && (
              <PhotoUploadCard title="Add Damage" subtitle="Optional close-up of any damage" onClick={() => void damage.add("exterior-damage")} />
            )}
            <p className="text-footnote mt-1 text-text-3">No damage? Tap Next to continue.</p>
          </>
        ) : (
          (() => {
            const key = REQUIRED_KEYS[current];

            return (
              <>
                <ChecklistSectionTitle>{REQUIRED_LABELS[key].title}</ChecklistSectionTitle>
                <PhotoUploadCard
                  title={REQUIRED_LABELS[key].title}
                  subtitle={required.subtitleFor(key, REQUIRED_LABELS[key].subtitle)}
                  imageUri={required.photos[key].localUri}
                  uploading={required.photos[key].status === "uploading"}
                  failed={required.photos[key].status === "failed"}
                  onClick={() => void required.capture({ key, label: `exterior-${REQUIRED_IMAGE_TYPES[key]}` })}
                  onRemove={() => void required.remove(key)}
                  footer={
                    required.photos[key].status === "uploaded" ? (
                      <SidePhotoCheck
                        // Wait for the car: the photo is compared with it.
                        imageUrl={car ? required.photos[key].fileUrl : undefined}
                        side={REQUIRED_IMAGE_TYPES[key] as ExteriorSide}
                        checklistType="PRE_TRIP"
                        trackerId={activeTrackerId || undefined}
                        vehicleId={car?.id}
                        stepLabel={`${REQUIRED_LABELS[key].title} photo`}
                        onRetake={() => void required.capture({ key, label: `exterior-${REQUIRED_IMAGE_TYPES[key]}` })}
                        onAskSupport={setAskIssue}
                      />
                    ) : undefined
                  }
                />
                {hasSavedExteriorChecklist && !required.photos[key].localUri && (
                  <p className="text-footnote mt-1 text-text-3">Already saved. Tap Next Photo to carry on, or take it again.</p>
                )}
              </>
            );
          })()
        )}
      </div>
      <AskSupportSheet issue={askIssue} onClose={() => setAskIssue(null)} />
    </ChecklistShell>
  );
}
