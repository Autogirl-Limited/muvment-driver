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
import { BackButton } from "@/components/ui/BackButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { NavBar, Screen } from "@/components/ui/Screen";
import { carLabel, hasOtherCarPhoto, plateCarOf, useReportCar } from "@/hooks/useReportCar";
import { useStepGate } from "@/hooks/useStepGate";
import { usePhotoChecks } from "@/lib/api/hooks/useChecklistAi";
import { clearPhotoDraft, usePhotoList, usePhotoSlots } from "@/hooks/usePhotoSlot";
import { getApiErrorMessage, isChecklistStepConflictError } from "@/lib/api/errors";
import {
  submittedImagesFor,
  usePostRideChecklistAggregate,
  useSubmitExteriorChecklist,
  useSubmittedChecklistPhotos,
  useTodayChecklist,
} from "@/lib/api/hooks/usePreRideChecklist";
import { useHandover } from "@/lib/api/hooks/useHandovers";
import type { ExteriorSide, ExteriorUploadImage } from "@/lib/api/types";
import { POST_RIDE_DAMAGE_CONFIG, POST_RIDE_EXTERIOR_PHOTOS } from "@/lib/data/tripTimeline";
import { getChecklistStepRoute, getGuardedChecklistStepRoute } from "@/lib/utils/checklistNavigation";
import { POST_RIDE_STEP_LOCK_ENABLED } from "@/lib/utils/checklistNavigation";
import { isChecklistPhotoUploaded, pickSubmittedImages, toChecklistUploadedPhoto } from "@/lib/utils/checklistPhotos";
import { handoverExteriorFields, rememberHandoverTracker, useChecklistHandoverId } from "@/lib/handover/handoverChecklist";
import { usePersistentIdempotencyKey } from "@/lib/utils/persistentIdempotencyKey";
import { useToast } from "@/providers/ToastProvider";

type RequiredKey = (typeof POST_RIDE_EXTERIOR_PHOTOS)[number]["id"];

const REQUIRED_KEYS = POST_RIDE_EXTERIOR_PHOTOS.map((photo) => photo.id) as readonly RequiredKey[];
const REQUIRED_IMAGE_TYPES: Record<RequiredKey, ExteriorUploadImage> = {
  back: "BACK",
  front: "FRONT",
  leftSide: "LEFT_SIDE",
  rightSide: "RIGHT_SIDE",
};

export default function PostRideStep2Page() {
  const router = useRouter();
  // "Ask support" on a photo the app couldn't use: sends the photo and message to the Help chat.
  const [askIssue, setAskIssue] = useState<AskSupportIssue | null>(null);
  const toast = useToast();
  const activeTrackerId = useSearchParams().get("trackerId")?.trim() ?? "";
  const submitExteriorChecklist = useSubmitExteriorChecklist();
  const aggregateQuery = usePostRideChecklistAggregate(activeTrackerId);
  const todayChecklistQuery = useTodayChecklist();
  const aggregate = aggregateQuery.data?.data;
  const hasSavedExteriorChecklist = aggregate?.postTripSummary?.exteriorPhotos?.valid === true;
  const handoverId = useChecklistHandoverId();
  const handoverQuery = useHandover(handoverId);
  const draftScope = activeTrackerId || (handoverId ? `handover-${handoverId}` : "");
  const idempotencyKey = usePersistentIdempotencyKey(`post-trip-exterior-${draftScope}`);
  const [current, setCurrent] = useState(0);
  const required = usePhotoSlots(REQUIRED_KEYS, draftScope ? `post-exterior:${draftScope}` : undefined);
  const damage = usePhotoList(POST_RIDE_DAMAGE_CONFIG.maxPhotos, draftScope ? `post-exterior-damage:${draftScope}` : undefined);

  // A Post-Ride report is about its Pre-Ride's car (or the handover's), so it can only be confirmed here.
  const preRideVehicle = aggregate?.preTripSummary?.vehicleInfo;
  const handoverVehicle = handoverQuery.data?.outgoingVehicle ?? undefined;
  const reportCar = useReportCar({
    checklistType: "POST_TRIP",
    fixedCar: preRideVehicle
      ? { id: preRideVehicle.vehicleId, identifier: preRideVehicle.vehicleIdentifier, name: preRideVehicle.vehicleName }
      : handoverVehicle && {
          id: handoverVehicle.id,
          identifier: handoverVehicle.plate ?? undefined,
          name: handoverVehicle.name ?? undefined,
        },
    hasSavedExterior: hasSavedExteriorChecklist,
    savedConfirmed: aggregate?.postTripSummary?.vehicleConfirmed,
    trackerId: activeTrackerId || undefined,
  });
  const { car } = reportCar;
  const photoChecks = usePhotoChecks(
    required.list.flatMap((photo) => (isChecklistPhotoUploaded(photo) && photo.fileUrl ? [photo.fileUrl] : [])),
  );
  const plateCar = plateCarOf(photoChecks, car?.id);
  const needsCarCheck = Boolean(car) && !reportCar.confirmed && hasOtherCarPhoto(photoChecks, car?.id);

  // Saved on another phone (or this one lost its copy): show what was submitted.
  const submittedQuery = useSubmittedChecklistPhotos(activeTrackerId || undefined, { enabled: hasSavedExteriorChecklist });
  const { restore: restoreRequired } = required;
  const { restore: restoreDamage } = damage;
  useEffect(() => {
    const images = submittedImagesFor(submittedQuery.data, "EXTERIOR", "POST_TRIP");
    if (images.length === 0) return;
    restoreRequired(pickSubmittedImages(images, REQUIRED_IMAGE_TYPES));
    restoreDamage(images.filter((image) => image.type === "DAMAGE"));
  }, [restoreDamage, restoreRequired, submittedQuery.data]);
  const photoSteps: PhotoStep[] = [
    ...POST_RIDE_EXTERIOR_PHOTOS.map((photo) => ({
      key: photo.id,
      label: photo.title.replace(" Side", ""),
      state: toShotTileState(required.photos[photo.id].status, hasSavedExteriorChecklist),
    })),
    {
      key: "damage",
      label: "Damage",
      optional: true,
      state: damage.photos.some(isChecklistPhotoUploaded) ? ("uploaded" as const) : damage.hasFailedUpload ? ("failed" as const) : ("empty" as const),
    },
  ];
  const isDamageStep = current === photoSteps.length - 1;

  const stepGate = useStepGate({
    aggregate: aggregate,
    flow: "postRide",
    isError: aggregateQuery.isError,
    isFetching: aggregateQuery.isFetching,
    onRecheck: () => void aggregateQuery.refetch(),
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
    setCurrent(photoSteps.length - 1);
  }, [current, hasSavedExteriorChecklist, photoSteps.length, required.list]);

  const isNextEnabled =
    (hasSavedExteriorChecklist || required.list.every(isChecklistPhotoUploaded)) &&
    Boolean(activeTrackerId ? aggregate : handoverId) &&
    !required.hasPendingUpload &&
    !damage.hasPendingUpload &&
    !required.hasFailedUpload &&
    !damage.hasFailedUpload &&
    !needsCarCheck &&
    !reportCar.isSaving &&
    !submitExteriorChecklist.isPending;

  const recoverConflict = async () => {
    if (handoverId) {
      const found = (await handoverQuery.refetch()).data?.outgoingChecklist?.trackerId;
      if (!found || activeTrackerId) return false;
      rememberHandoverTracker(found, handoverId);
      router.replace(getChecklistStepRoute("postRide", found, 2));
      return true;
    }

    const result = await todayChecklistQuery.refetch();
    const today = result.data?.data;

    if (today?.checklistTrackerId?.trim() !== activeTrackerId || today?.postTripSummary?.exteriorPhotos?.valid !== true) {
      return false;
    }

    router.replace(getChecklistStepRoute("postRide", activeTrackerId, 3));
    return true;
  };

  const handleNext = async () => {
    if (!draftScope || !isNextEnabled) return;

    if (hasSavedExteriorChecklist) {
      router.push(getChecklistStepRoute("postRide", activeTrackerId, 3));
      return;
    }

    try {
      const response = await submitExteriorChecklist.mutateAsync({
        idempotencyKey,
        idempotencyScopeId: draftScope,
        payload: {
          ...(activeTrackerId ? { checklistTrackerId: activeTrackerId } : {}),
          ...handoverExteriorFields(handoverId),
          checklistType: "POST_TRIP",
          ...(reportCar.confirmed ? { vehicleConfirmed: true } : {}),
          uploadPhotos: [
            ...REQUIRED_KEYS.map((key) => ({
              ...toChecklistUploadedPhoto(required.photos[key]),
              exteriorUploadImage: REQUIRED_IMAGE_TYPES[key],
            })),
            ...damage.photos.filter(isChecklistPhotoUploaded).map((photo) => ({
              ...toChecklistUploadedPhoto(photo),
              exteriorUploadImage: "DAMAGE" as const,
            })),
          ],
        },
        trackerId: activeTrackerId || undefined,
      });
      const resolvedTrackerId = activeTrackerId || response.data.checklistTrackerId?.trim();

      if (!resolvedTrackerId) {
        throw new Error("Checklist tracker was not returned after exterior upload.");
      }

      if (handoverId) rememberHandoverTracker(resolvedTrackerId, handoverId);
      clearPhotoDraft(`post-exterior:${draftScope}`);
      clearPhotoDraft(`post-exterior-damage:${draftScope}`);
      router.push(getChecklistStepRoute("postRide", resolvedTrackerId, 3));
    } catch (error) {
      if (isChecklistStepConflictError(error)) {
        try {
          if (await recoverConflict()) return;
        } catch {
          // keep original error
        }
      }
      toast.error("Exterior photos failed", getApiErrorMessage(error) ?? "Please try again.");
    }
  };

  if (!draftScope) {
    return (
      <Screen>
        <NavBar left={<BackButton href="/home" />} />
        <EmptyState title="Report unavailable" description="Missing checklist tracker. Please open the report from Home." />
      </Screen>
    );
  }

  return (
    <ChecklistShell
      currentStep={2}
      allowForward={!POST_RIDE_STEP_LOCK_ENABLED}
      stepLabels={["Car", "Exterior", "Interior", "Submit"]}
      title="Exterior Photos"
      banner="Capture every side clearly before continuing to the interior inspection."
      onStepPress={(step) => {
        if (!activeTrackerId) return;
        router.replace(getGuardedChecklistStepRoute({ aggregate, flow: "postRide", requestedStep: step, trackerId: activeTrackerId }));
      }}
      footer={{
        children: needsCarCheck
          ? "First, answer the question above"
          : isDamageStep
          ? aggregateQuery.isError
            ? "Retry progress check"
            : submitExteriorChecklist.isPending
              ? "Saving exterior..."
              : "Next"
          : photoSteps[current].state === "uploading"
            ? "Uploading..."
            : "Next Photo",
        loading: isDamageStep ? submitExteriorChecklist.isPending : photoSteps[current].state === "uploading",
        disabled: stepGate.blocked || needsCarCheck || (isDamageStep ? !isNextEnabled && !aggregateQuery.isError : !["uploaded", "saved"].includes(photoSteps[current].state)),
        onClick: () => {
          if (!isDamageStep) {
            setCurrent((value) => Math.min(value + 1, photoSteps.length - 1));
            return;
          }
          if (aggregateQuery.isError) {
            void aggregateQuery.refetch();
            return;
          }
          void handleNext();
        },
      }}
    >
      {stepGate.notice}
      {car && !needsCarCheck && <CarStrip car={car} />}
      <PhotoStepper steps={photoSteps} current={current} onSelect={setCurrent} />

      {needsCarCheck && car && (
        <CarCheckCard
          car={car}
          message={
            plateCar
              ? `The number plate in your photo is ${plateCar.identifier}. Your morning report was for ${car.identifier}.`
              : "Your photos look like another car."
          }
          onAskSupport={() =>
            setAskIssue({
              appMessage: `The photos don't look like ${carLabel(car)}.`,
              checklistType: "POST_TRIP",
              imageUrl: photoChecks.find((check) => check.outcome === "DIFFERENT_CAR")?.imageUrl,
              stepLabel: "Car check",
            })
          }
          onConfirm={() => void reportCar.confirm()}
          saving={reportCar.isSaving}
        />
      )}

      <div key={photoSteps[current].key} className="anim-fade-in mt-5">
        {isDamageStep ? (
          <>
            <ChecklistSectionTitle>Damage Photos (Optional, Up to {POST_RIDE_DAMAGE_CONFIG.maxPhotos})</ChecklistSectionTitle>
            {damage.photos.map((photo, index) => (
              <PhotoUploadCard
                key={`damage-${index}`}
                title={POST_RIDE_DAMAGE_CONFIG.title}
                subtitle={damage.subtitleFor(photo, POST_RIDE_DAMAGE_CONFIG.subtitle)}
                imageUri={photo.localUri}
                uploading={photo.status === "uploading"}
                failed={photo.status === "failed"}
                onClick={() => void damage.retake(index, "post-exterior-damage", activeTrackerId)}
                onRemove={() => void damage.remove(index)}
                footer={
                  photo.status === "uploaded" ? (
                    <PhotoInsightNote
                      imageUrl={photo.fileUrl}
                      kind="DAMAGE"
                      label="Damage close-up"
                      checklistType="POST_TRIP"
                      trackerId={activeTrackerId || undefined}
                      stepLabel="Damage photo"
                      onRetake={() => void damage.retake(index, "post-exterior-damage", activeTrackerId)}
                      onAskSupport={setAskIssue}
                    />
                  ) : undefined
                }
              />
            ))}
            {damage.photos.length < POST_RIDE_DAMAGE_CONFIG.maxPhotos && (
              <PhotoUploadCard
                title={POST_RIDE_DAMAGE_CONFIG.title}
                subtitle={POST_RIDE_DAMAGE_CONFIG.subtitle}
                onClick={() => void damage.add("post-exterior-damage", activeTrackerId)}
              />
            )}
            <p className="text-footnote mt-1 text-text-3">No new damage? Tap Next to continue.</p>
          </>
        ) : (
          (() => {
            const photo = POST_RIDE_EXTERIOR_PHOTOS[current];

            return (
              <>
                <ChecklistSectionTitle>{photo.title}</ChecklistSectionTitle>
                <PhotoUploadCard
                  title={photo.title}
                  subtitle={required.subtitleFor(photo.id, photo.subtitle)}
                  imageUri={required.photos[photo.id].localUri}
                  uploading={required.photos[photo.id].status === "uploading"}
                  failed={required.photos[photo.id].status === "failed"}
                  onClick={() =>
                    void required.capture({ key: photo.id, label: `post-exterior-${REQUIRED_IMAGE_TYPES[photo.id]}`, entityId: activeTrackerId })
                  }
                  onRemove={() => void required.remove(photo.id)}
                  footer={
                    required.photos[photo.id].status === "uploaded" ? (
                      <SidePhotoCheck
                        imageUrl={required.photos[photo.id].fileUrl}
                        side={REQUIRED_IMAGE_TYPES[photo.id] as ExteriorSide}
                        checklistType="POST_TRIP"
                        trackerId={activeTrackerId || undefined}
                        stepLabel={`${photo.title} photo`}
                        onRetake={() =>
                          void required.capture({ key: photo.id, label: `post-exterior-${REQUIRED_IMAGE_TYPES[photo.id]}`, entityId: activeTrackerId })
                        }
                        onAskSupport={setAskIssue}
                      />
                    ) : undefined
                  }
                />
                {hasSavedExteriorChecklist && !required.photos[photo.id].localUri && (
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
