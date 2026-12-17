"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, WifiOff } from "lucide-react";

import { AskSupportSheet, type AskSupportIssue } from "@/components/checklist/AskSupportSheet";
import { CallDispatcher } from "@/components/checklist/CallDispatcher";
import { CarQuestion } from "@/components/checklist/CarQuestion";
import { ChecklistShell } from "@/components/checklist/ChecklistShell";
import { FindCarByPlate } from "@/components/checklist/FindCarByPlate";
import { VehicleChoice } from "@/components/checklist/VehicleChoice";
import { Spinner } from "@/components/ui/Spinner";
import { carLabel, useReportCar, type ReportCar } from "@/hooks/useReportCar";
import { usePreRideChecklistSummary } from "@/lib/api/hooks/usePreRideChecklist";
import { useHandover } from "@/lib/api/hooks/useHandovers";
import { useChecklistHandoverId } from "@/lib/handover/handoverChecklist";
import { useCurrentUser } from "@/lib/api/hooks/useUsers";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import {
  getChecklistStepRoute,
  getGuardedChecklistStepRoute,
  getPreRideStarterStepRoute,
  PRE_RIDE_STEP_LOCK_ENABLED,
} from "@/lib/utils/checklistNavigation";
import { readChecklistVehicleSelection, type ChecklistVehicleSelection } from "@/lib/utils/checklistVehicleSelection";

/** ask: "is this your car?" · list: tap your car · find: type the plate's numbers. */
type View = "ask" | "list" | "find";

/**
 * Step 1: the driver says which car they are driving. Written for people who
 * rarely use a phone: one question per screen, the number plate drawn big, and
 * nothing moves on until they have said yes to a plate they can see.
 */
export default function ChecklistStep1Page() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTrackerId = searchParams.get("trackerId")?.trim() || undefined;
  const change = searchParams.get("change");
  const userId = useCurrentUser().data?.data.userId?.trim();
  const handoverId = useChecklistHandoverId();
  const handoverQuery = useHandover(handoverId);
  // A handover report is for the car being taken over, not the driver's usual one.
  const handoverVehicle = handoverQuery.data?.incomingVehicle ?? handoverQuery.data?.outgoingVehicle;
  // undefined until read, null when the driver picked no invoice vehicle.
  const [vehicleSelection, setVehicleSelection] = useState<ChecklistVehicleSelection | null>();
  const [askIssue, setAskIssue] = useState<AskSupportIssue | null>(null);
  const [isOtherCar, setIsOtherCar] = useState(false);
  // Where the driver's own taps have taken them, and the car they are being asked about.
  const [chosenView, setChosenView] = useState<View>();
  const [tapped, setTapped] = useState<ReportCar>();
  const summaryQuery = usePreRideChecklistSummary(activeTrackerId, { enabled: Boolean(activeTrackerId) });
  const summary = summaryQuery.data?.data;
  const summaryVehicle = summary?.vehicleInfo;
  const invoiceVehicle = activeTrackerId ? undefined : vehicleSelection?.vehicle;
  const reportCar = useReportCar({
    checklistType: "PRE_TRIP",
    fixedCar: handoverId
      ? { id: handoverVehicle?.id, identifier: handoverVehicle?.plate?.trim(), name: handoverVehicle?.name?.trim() }
      : invoiceVehicle && { ...invoiceVehicle, imageUrl: invoiceVehicle.imageUrl ?? undefined },
    hasSavedExterior: Boolean(summary?.exteriorPhotos?.valid),
    savedCar: summaryVehicle && {
      id: summaryVehicle.vehicleId,
      identifier: summaryVehicle.vehicleIdentifier?.trim() || undefined,
      imageUrl: summaryVehicle.vehicleImageUrl?.trim() || undefined,
      name: summaryVehicle.vehicleName?.trim() || undefined,
    },
    trackerId: activeTrackerId,
    userId,
  });
  const { canChange, options } = reportCar;

  useEffect(() => {
    if (userId) setVehicleSelection(readChecklistVehicleSelection(userId) ?? null);
  }, [userId]);

  // With one car there is nothing to choose between, but the driver still says yes to it.
  const asked = tapped ?? reportCar.car ?? (options.length === 1 ? options[0] : undefined);
  const hasAsked = Boolean(asked?.name || asked?.identifier);
  const isLoading = handoverId
    ? !hasAsked && handoverQuery.isLoading
    : !userId ||
      vehicleSelection === undefined ||
      (Boolean(activeTrackerId) && !summary && !summaryQuery.isError) ||
      reportCar.isLoading;
  const isError =
    !isLoading && (summaryQuery.isError || (!hasAsked && (handoverId ? !handoverVehicle : reportCar.isError)));

  // Cars to offer once the driver has said no to one.
  const others = options.filter((option) => option.id !== asked?.id);
  const startView: View =
    canChange && change === "find"
      ? "find"
      : canChange && change
        ? others.length > 0 ? "list" : "find"
        : hasAsked ? "ask" : options.length > 0 ? "list" : "find";
  const view = chosenView ?? startView;

  const goOn = () =>
    router.push(
      activeTrackerId ? getChecklistStepRoute("preRide", activeTrackerId, 2) : getPreRideStarterStepRoute(2, handoverId),
    );

  const sayYes = async () => {
    if (!asked) return;
    if (!canChange || (await reportCar.select(asked))) goOn();
  };

  const sayNo = () => {
    if (handoverId && !SUPPORT_CHAT_ENABLED) {
      setIsOtherCar(true);
      return;
    }
    if (handoverId) {
      setAskIssue({
        appMessage: `${carLabel(asked ?? {})} is not the car I am taking over.`,
        checklistType: "PRE_TRIP",
        stepLabel: "Car for this report",
      });
      return;
    }
    if (invoiceVehicle) {
      router.push("/checklist/invoice");
      return;
    }
    setChosenView(others.length > 0 ? "list" : "find");
  };

  const askAbout = (car: ReportCar) => {
    setTapped(car);
    setChosenView("ask");
    window.scrollTo({ top: 0 });
  };

  const onStepPress = (step: number) => {
    // Going ahead is the "Yes" button's job.
    if (step > 1 && activeTrackerId) {
      router.replace(
        getGuardedChecklistStepRoute({ flow: "preRide", requestedStep: step, summary, trackerId: activeTrackerId }),
      );
    }
  };

  if (isLoading || isError) {
    return (
      <ChecklistShell
        currentStep={1}
        title={isLoading ? "Finding your car..." : "We can't show your car"}
        footer={
          isLoading
            ? undefined
            : {
                children: "Try again",
                className: "h-[60px] text-[18px]",
                onClick: () => {
                  if (activeTrackerId) void summaryQuery.refetch();
                  void (handoverId ? handoverQuery.refetch() : reportCar.refetch());
                },
              }
        }
      >
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size={40} />
          </div>
        ) : (
          <div role="alert" className="flex flex-col items-center py-8 text-center">
            <WifiOff size={56} className="text-text-4" aria-hidden />
            <p className="mt-4 text-[18px] leading-snug text-text">Check that your internet is on. Then tap Try again.</p>
          </div>
        )}
      </ChecklistShell>
    );
  }

  if (view === "ask" && asked) {
    return (
      <ChecklistShell
        currentStep={1}
        allowForward={!PRE_RIDE_STEP_LOCK_ENABLED}
        onStepPress={onStepPress}
        title="Is this the car you are driving?"
        onBack={tapped ? () => setChosenView(others.length > 0 ? "list" : "find") : undefined}
        footer={{
          children: "Yes, this is my car",
          className: "h-[64px] text-[19px]",
          icon: <Check size={24} strokeWidth={3} />,
          loading: reportCar.isSaving,
          onClick: () => void sayYes(),
        }}
        secondary={{
          children: "No, it is another car",
          className: "h-[56px] text-[18px]",
          disabled: reportCar.isSaving,
          onClick: sayNo,
        }}
      >
        <CarQuestion car={asked} hint="Look at the number plate on your car. Is it the same as this one?" />
        {isOtherCar && <CallDispatcher>Call your dispatcher. Tell them you are in another car.</CallDispatcher>}
        <AskSupportSheet issue={askIssue} onClose={() => setAskIssue(null)} />
      </ChecklistShell>
    );
  }

  // The car already on the report, when the driver came to change it.
  const listed = change && !tapped && others.length > 0 ? others : options;

  if (view === "list" && listed.length > 0) {
    return (
      <ChecklistShell currentStep={1} title="Which car are you driving?" onBack={change ? () => router.back() : undefined}>
        <p className="mb-4 text-[17px] leading-snug text-text-2">Look at the number plate on your car. Tap the same one here.</p>
        <VehicleChoice cars={listed} disabled={reportCar.isSaving} onSelect={askAbout} />
        <button
          type="button"
          onClick={() => setChosenView("find")}
          className="pressable mt-3 min-h-[60px] w-full rounded-[20px] border-2 border-dashed border-border-strong px-4 text-[18px] font-semibold text-text"
        >
          My car is not here
        </button>
      </ChecklistShell>
    );
  }

  return (
    <ChecklistShell
      currentStep={1}
      title="What is your car's number?"
      onBack={options.length > 0 ? () => setChosenView(options.length > 1 ? "list" : "ask") : undefined}
    >
      <p className="mb-4 text-[17px] leading-snug text-text-2">Go to the front of your car. Look at the number plate.</p>
      <FindCarByPlate
        onSelect={askAbout}
        onAskSupport={(typed) =>
          setAskIssue({
            appMessage: typed ? `I can't find my car. The numbers on the plate are ${typed}.` : "I can't find my car in the app.",
            checklistType: "PRE_TRIP",
            stepLabel: "Car for this report",
          })
        }
      />
      <AskSupportSheet issue={askIssue} onClose={() => setAskIssue(null)} />
    </ChecklistShell>
  );
}
