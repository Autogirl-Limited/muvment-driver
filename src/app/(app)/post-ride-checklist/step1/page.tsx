"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check } from "lucide-react";

import { AskSupportSheet, type AskSupportIssue } from "@/components/checklist/AskSupportSheet";
import { CallDispatcher } from "@/components/checklist/CallDispatcher";
import { CarQuestion } from "@/components/checklist/CarQuestion";
import { ChecklistShell } from "@/components/checklist/ChecklistShell";
import { BackButton } from "@/components/ui/BackButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { NavBar, Screen } from "@/components/ui/Screen";
import { usePostRideChecklistAggregate } from "@/lib/api/hooks/usePreRideChecklist";
import { useHandover } from "@/lib/api/hooks/useHandovers";
import { useDriverTrips } from "@/lib/api/hooks/useTrips";
import { getChecklistStepRoute, getGuardedChecklistStepRoute, getPostRideUnlockedStep } from "@/lib/utils/checklistNavigation";
import { POST_RIDE_STEP_LOCK_ENABLED } from "@/lib/utils/checklistNavigation";
import { useChecklistHandoverId } from "@/lib/handover/handoverChecklist";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import { getAssignedVehicleTrip, getPostRidePilotReportTrip } from "@/lib/utils/pilotReports";

export default function PostRideStep1Page() {
  const router = useRouter();
  const activeTrackerId = useSearchParams().get("trackerId")?.trim() || undefined;
  const aggregateQuery = usePostRideChecklistAggregate(activeTrackerId);
  const driverTripsQuery = useDriverTrips({ page: 0, size: 20 });
  const aggregate = aggregateQuery.data?.data;
  const handoverId = useChecklistHandoverId();
  const handoverVehicle = useHandover(handoverId).data?.outgoingVehicle;
  const hasAggregate = Boolean(aggregate);
  const isCheckingProgress = !hasAggregate && aggregateQuery.isFetching;
  const driverTrips = driverTripsQuery.data?.data.content ?? [];
  const fallbackTrip = getPostRidePilotReportTrip(driverTrips) ?? getAssignedVehicleTrip(driverTrips);
  // The car of the morning report. The after-ride photos have to be of the same one.
  const morningCar = aggregate?.preTripSummary?.vehicleInfo;
  const car = {
    identifier: (handoverId ? handoverVehicle?.plate : (morningCar?.vehicleIdentifier ?? fallbackTrip?.vehicleIdentifier))?.trim(),
    imageUrl: (handoverId ? undefined : (morningCar?.vehicleImageUrl ?? fallbackTrip?.primaryVehicleImage)) ?? undefined,
    name: (handoverId ? handoverVehicle?.name : (morningCar?.vehicleName ?? fallbackTrip?.vehicleName))?.trim(),
  };
  const [askIssue, setAskIssue] = useState<AskSupportIssue | null>(null);
  const [isOtherCar, setIsOtherCar] = useState(false);

  // A handover report has no tracker until its exterior photos are sent.
  if (!activeTrackerId && !handoverId) {
    return (
      <Screen>
        <NavBar left={<BackButton href="/home" />} />
        <EmptyState title="Report unavailable" description="Missing checklist tracker. Please go back and select the report again." />
      </Screen>
    );
  }

  return (
    <ChecklistShell
      currentStep={1}
      allowForward={!POST_RIDE_STEP_LOCK_ENABLED}
      stepLabels={["Car", "Exterior", "Interior", "Submit"]}
      title={hasAggregate || handoverId ? "Are you still in this car?" : "Finding your car..."}
      onStepPress={(step) => {
        if (!activeTrackerId) return;
        router.replace(getGuardedChecklistStepRoute({ aggregate, flow: "postRide", requestedStep: step, trackerId: activeTrackerId }));
      }}
      footer={{
        children: isCheckingProgress ? "Please wait..." : aggregateQuery.isError ? "Try again" : "Yes, this is my car",
        className: "h-[64px] text-[19px]",
        icon: aggregateQuery.isError ? undefined : <Check size={24} strokeWidth={3} />,
        loading: isCheckingProgress,
        disabled: isCheckingProgress || (Boolean(activeTrackerId) && !hasAggregate && !aggregateQuery.isError),
        onClick: () => {
          if (!activeTrackerId) {
            router.push(`/post-ride-checklist/step2?handoverId=${encodeURIComponent(handoverId ?? "")}`);
            return;
          }
          if (aggregateQuery.isError) {
            void aggregateQuery.refetch();
            return;
          }
          router.push(getChecklistStepRoute("postRide", activeTrackerId, getPostRideUnlockedStep(aggregate)));
        },
      }}
      secondary={
        !aggregateQuery.isError && (hasAggregate || handoverId)
          ? {
              children: "No, it is another car",
              className: "h-[56px] text-[18px]",
              onClick: () => {
                if (!SUPPORT_CHAT_ENABLED) {
                  setIsOtherCar(true);
                  return;
                }
                setAskIssue({
                  appMessage: `My morning report was for ${[car.name, car.identifier].filter(Boolean).join(" · ")}. I am in another car now.`,
                  checklistType: "POST_TRIP",
                  stepLabel: "Car for this report",
                });
              },
            }
          : undefined
      }
    >
      {aggregateQuery.isError ? (
        <p role="alert" className="text-[18px] leading-snug text-text">
          Check that your internet is on. Then tap Try again.
        </p>
      ) : (
        (hasAggregate || handoverId) && (
          <CarQuestion
            car={car}
            hint={
              handoverId
                ? "Look at the number plate on your car. Is it the same as this one?"
                : "You used this car for your morning report. Look at the number plate. Is it the same?"
            }
          />
        )
      )}
      {isOtherCar && <CallDispatcher>Call your dispatcher. Tell them you are in another car.</CallDispatcher>}
      <AskSupportSheet issue={askIssue} onClose={() => setAskIssue(null)} />
    </ChecklistShell>
  );
}
