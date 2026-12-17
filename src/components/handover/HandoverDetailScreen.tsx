"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, MapPin, Phone } from "lucide-react";

import { BackButton } from "@/components/ui/BackButton";
import { Pill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { OTPInput } from "@/components/ui/OTPInput";
import { NavBar, Screen, SectionHeader } from "@/components/ui/Screen";
import { usePhotoSlots, clearPhotoDraft } from "@/hooks/usePhotoSlot";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { Handover, HandoverSide, VerificationMethod } from "@/lib/api/handoverTypes";
import { useHandover, useHandoverActions, useMyHandoverSide } from "@/lib/api/hooks/useHandovers";
import { useDriverNotificationSettings } from "@/lib/api/hooks/useDriverSettings";
import { useDriverTrip } from "@/lib/api/hooks/useTrips";
import {
  getAcceptKey,
  getHandoverStatus,
  HANDOVER_STATUS_UI,
  HANDOVER_TYPE_LABEL,
  isHandoverActive,
  VERIFICATION_METHODS,
} from "@/lib/handover/handover";
import { rememberHandoverTracker } from "@/lib/handover/handoverChecklist";
import { clearHandoverCode } from "@/lib/handover/handoverCode";
import { getMapsSearchUrl } from "@/lib/utils/deviceActions";
import { isChecklistPhotoUploaded } from "@/lib/utils/checklistPhotos";
import { formatLagosDateTime } from "@/lib/utils/lagosTime";
import { useToast } from "@/providers/ToastProvider";

import { HandoverStep, handoverTitle } from "./HandoverBits";
import { HandoverCodePanel } from "./HandoverCodePanel";

type Actions = ReturnType<typeof useHandoverActions>;

const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
};

const useRunAction = () => {
  const toast = useToast();
  return async (title: string, action: () => Promise<unknown>) => {
    try {
      await action();
      return true;
    } catch (error) {
      toast.error(title, getApiErrorMessage(error) ?? "Please try again.");
      return false;
    }
  };
};

/** Opens the normal Pre-Ride / Post-Ride screens for this driver's side of the handover. */
const ChecklistAction = ({
  handover,
  side,
  variant = "primary",
}: {
  handover: Handover;
  side: HandoverSide;
  variant?: "primary" | "outline";
}) => {
  const router = useRouter();
  const checklist = side === "OUTGOING" ? handover.outgoingChecklist : handover.incomingChecklist;
  const base = side === "OUTGOING" ? "/post-ride-checklist" : "/checklist";
  const report = side === "OUTGOING" ? "Post-Ride" : "Pre-Ride";

  const open = () => {
    const params = new URLSearchParams({ handoverId: handover.id });
    if (checklist?.trackerId) {
      rememberHandoverTracker(checklist.trackerId, handover.id);
      params.set("trackerId", checklist.trackerId);
    }
    router.push(`${base}/step1?${params.toString()}`);
  };

  return (
    <Button variant={variant} size="md" onClick={open}>
      {checklist?.trackerId ? `Continue ${report} report` : `Start ${report} report`}
    </Button>
  );
};

const checklistDetail = (result?: string) =>
  result === "PASS"
    ? "Sent"
    : result === "FAIL"
      ? "This report did not pass. Contact operations."
      : "Not sent yet";

const VerifyIncoming = ({ handover, actions }: { handover: Handover; actions: Actions }) => {
  const run = useRunAction();
  const [method, setMethod] = useState<VerificationMethod>();
  const draftKey = `handover-identity:${handover.id}`;
  const slot = usePhotoSlots(["id"] as const, draftKey);
  const photo = slot.photos.id;

  const submit = async () => {
    if (!method) return;
    const ok = await run("Couldn't verify the driver", () =>
      actions.verifyIncoming.mutateAsync({ method, photoUrl: isChecklistPhotoUploaded(photo) ? photo.fileUrl : undefined }),
    );
    if (ok) clearPhotoDraft(draftKey);
  };

  return (
    <div>
      <div className="mb-4 space-y-2" role="radiogroup" aria-label="How did you check their identity?">
        {VERIFICATION_METHODS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={method === option.value}
            onClick={() => setMethod(option.value)}
            className={`pressable block w-full rounded-xl border px-4 py-3 text-left text-[15px] ${
              method === option.value ? "border-accent bg-accent-soft font-semibold text-accent-text" : "border-border bg-surface text-text"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => void slot.capture({ key: "id", label: "handover-identity" })}
        className="pressable mb-4 flex min-h-11 items-center gap-2 text-[14px] font-semibold text-accent-text"
      >
        <Camera size={18} />
        {photo.status === "uploading"
          ? "Uploading..."
          : photo.status === "failed"
            ? "Upload failed. Tap to retry"
            : isChecklistPhotoUploaded(photo)
              ? "Photo added. Tap to retake"
              : "Add a photo (optional)"}
      </button>
      <Button
        size="md"
        disabled={!method || photo.status === "uploading"}
        loading={actions.verifyIncoming.isPending}
        onClick={() => void submit()}
      >
        Confirm identity
      </Button>
    </div>
  );
};

const AcceptForm = ({ handover, actions, enabled }: { handover: Handover; actions: Actions; enabled: boolean }) => {
  const run = useRunAction();
  const toast = useToast();
  const [code, setCode] = useState("");

  const accept = async () => {
    const ok = await run("Couldn't accept the handover", () =>
      actions.accept.mutateAsync({ code, idempotencyKey: getAcceptKey(handover.id) }),
    );
    if (ok) toast.success("Handover completed", "The trip is now yours.");
    else setCode("");
  };

  return (
    <div>
      <OTPInput value={code} onChange={setCode} />
      <Button disabled={!enabled || code.length !== 6} loading={actions.accept.isPending} onClick={() => void accept()}>
        Accept handover
      </Button>
    </div>
  );
};

const OutgoingSteps = ({ handover, actions, now }: { handover: Handover; actions: Actions; now: number }) => {
  const run = useRunAction();
  const tripQuery = useDriverTrip(handover.tripId);
  const trip = tripQuery.data?.data;
  const needsReport = handover.type === "DRIVER_SWAP";
  const started = handover.status !== "PENDING";
  const confirmed = Boolean(handover.tripConfirmedAt);
  const verified = Boolean(handover.identityVerifiedAt);
  const reportSent = handover.outgoingChecklist?.result === "PASS";

  return (
    <ol className="space-y-3">
      <HandoverStep number={1} title="Start the handover" done={started} active={!started}>
        <Button size="md" loading={actions.start.isPending} onClick={() => void run("Couldn't start", () => actions.start.mutateAsync())}>
          Start handover
        </Button>
      </HandoverStep>
      <HandoverStep number={2} title="Confirm the trip details" done={confirmed} active={started && !confirmed}>
        {trip && (
          <p className="text-callout mb-4 text-text-2">
            {[trip.tripCustomId, trip.customerName, trip.pickupLocation?.location, formatLagosDateTime(trip.startDateTime)]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <Button
          size="md"
          loading={actions.confirmTrip.isPending}
          onClick={() => void run("Couldn't confirm", () => actions.confirmTrip.mutateAsync())}
        >
          These details are correct
        </Button>
      </HandoverStep>
      <HandoverStep number={3} title="Check the other driver's identity" done={verified} active={confirmed && !verified}>
        <VerifyIncoming handover={handover} actions={actions} />
      </HandoverStep>
      {needsReport && (
        <HandoverStep
          number={4}
          title="Send your Post-Ride report"
          detail={checklistDetail(handover.outgoingChecklist?.result)}
          done={reportSent}
          active={verified && !reportSent && handover.outgoingChecklist?.result !== "FAIL"}
        >
          <ChecklistAction handover={handover} side="OUTGOING" />
        </HandoverStep>
      )}
      <HandoverStep number={needsReport ? 5 : 4} title="Give them the code" done={false} active={verified}>
        <HandoverCodePanel handover={handover} actions={actions} now={now} />
      </HandoverStep>
    </ol>
  );
};

const IncomingSteps = ({ handover, actions }: { handover: Handover; actions: Actions }) => {
  const started = handover.status !== "PENDING";
  const result = handover.incomingChecklist?.result;
  const reportSent = result === "PASS";
  const isVehicleSwap = handover.type === "VEHICLE_SWAP";
  // A vehicle swap never holds the code back for a report: the driver brings a car
  // they have already checked. The server has the final say.
  const canEnterCode = started && (isVehicleSwap || Boolean(handover.canAccept));

  return (
    <>
      {!started && (
        <p className="text-callout mb-3 text-text-2">
          The handover hasn&apos;t started yet. {handover.outgoingDriver.name ?? "The other driver"} starts it when you meet.
        </p>
      )}
      <ol className="space-y-3">
        {!isVehicleSwap && (
          <HandoverStep
            number={1}
            title="Send your Pre-Ride report"
            detail={checklistDetail(result)}
            done={reportSent}
            active={started && !reportSent && result !== "FAIL"}
          >
            <ChecklistAction handover={handover} side="INCOMING" />
          </HandoverStep>
        )}
        <HandoverStep
          number={isVehicleSwap ? 1 : 2}
          title="Enter the handover code"
          detail={canEnterCode ? `Ask ${handover.outgoingDriver.name ?? "the other driver"} for the 6-digit code.` : undefined}
          done={false}
          active={canEnterCode}
        >
          <AcceptForm handover={handover} actions={actions} enabled={canEnterCode} />
        </HandoverStep>
      </ol>
      {isVehicleSwap && started && !reportSent && result !== "FAIL" && (
        <div className="mt-4">
          <p className="text-footnote mb-2 text-text-3">
            If the app says a report is still needed for this car, send it here.
          </p>
          <ChecklistAction handover={handover} side="INCOMING" variant="outline" />
        </div>
      )}
    </>
  );
};

const CancelSheet = ({ open, onClose, actions }: { open: boolean; onClose: () => void; actions: Actions }) => {
  const run = useRunAction();
  const [reason, setReason] = useState("");

  const submit = async () => {
    if (await run("Couldn't cancel", () => actions.cancel.mutateAsync(reason.trim()))) onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Cancel handover">
      <p className="text-callout mb-3 text-text-2">The trip stays with the driver who has it now.</p>
      <textarea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Why are you cancelling?"
        aria-label="Reason for cancelling"
        rows={3}
        className="mb-4 w-full rounded-xl border border-border-strong bg-surface p-3 text-[16px] text-text outline-none focus:border-accent"
      />
      <Button variant="danger" disabled={!reason.trim()} loading={actions.cancel.isPending} onClick={() => void submit()}>
        Cancel handover
      </Button>
    </Sheet>
  );
};

const VehicleLine = ({ label, vehicle }: { label: string; vehicle?: Handover["outgoingVehicle"] }) =>
  vehicle ? (
    <div className="text-callout flex justify-between gap-3 text-text-3">
      <span>{label}</span>
      <span className="text-right font-medium text-text">{[vehicle.name, vehicle.plate].filter(Boolean).join(" · ")}</span>
    </div>
  ) : null;

const closedMessage = (handover: Handover, status: string, side: HandoverSide) => {
  if (status === "COMPLETED") {
    return side === "OUTGOING"
      ? `This trip is now with ${handover.incomingDriver.name ?? "the other driver"}.`
      : "The trip is now yours.";
  }
  const reason = status === "BLOCKED" ? handover.blockedReason : status === "CANCELLED" ? handover.cancelledReason : undefined;
  return [reason, "Contact operations if you need help."].filter(Boolean).join(" ");
};

export const HandoverDetailScreen = ({ id }: { id: string }) => {
  const router = useRouter();
  const now = useNow();
  const query = useHandover(id);
  const actions = useHandoverActions(id);
  const sideOf = useMyHandoverSide();
  const isLoadingMe = useDriverNotificationSettings().isLoading;
  const [cancelOpen, setCancelOpen] = useState(false);
  const handover = query.data;
  const side = sideOf(handover);
  const status = handover ? getHandoverStatus(handover, now) : undefined;

  useEffect(() => {
    if (status && !isHandoverActive(status)) clearHandoverCode(id);
  }, [id, status]);

  if (!handover || !status || !side) {
    const loading = query.isLoading || (Boolean(handover) && !side && isLoadingMe);
    return (
      <Screen>
        <NavBar left={<BackButton href="/handover" />} />
        <EmptyState
          loading={loading}
          title={loading ? "Loading handover" : "Handover unavailable"}
          description={loading ? "Fetching the details." : (getApiErrorMessage(query.error) ?? "Please try again.")}
        />
      </Screen>
    );
  }

  const other = side === "OUTGOING" ? handover.incomingDriver : handover.outgoingDriver;
  const active = isHandoverActive(status);
  const mapsUrl = getMapsSearchUrl({
    address: handover.meetupLocation ?? undefined,
    lat: handover.meetupLat,
    lng: handover.meetupLng,
  });

  return (
    <Screen>
      <NavBar left={<BackButton href="/handover" />} />
      <div className="anim-fade-in px-5 pb-10">
        <p className="text-eyebrow text-accent-text">{HANDOVER_TYPE_LABEL[handover.type]}</p>
        <h1 className="text-title-2 mt-0.5 mb-2 text-text">{handoverTitle(handover, side)}</h1>
        <Pill tone={HANDOVER_STATUS_UI[status].tone}>{HANDOVER_STATUS_UI[status].label}</Pill>

        <div className="card mt-4 mb-6 space-y-3 p-4">
          {other.phone && (
            <a href={`tel:${other.phone}`} className="text-callout flex items-center gap-2 font-medium text-accent-text">
              <Phone size={16} />
              Call {other.name ?? "driver"}
            </a>
          )}
          {handover.meetupLocation && (
            <a href={mapsUrl ?? undefined} target="_blank" rel="noreferrer" className="text-callout flex items-center gap-2 text-text">
              <MapPin size={16} className="shrink-0 text-text-3" />
              Meet at {handover.meetupLocation}
            </a>
          )}
          <VehicleLine
            label={handover.type === "VEHICLE_SWAP" ? "Current car" : "Car"}
            vehicle={handover.outgoingVehicle}
          />
          <VehicleLine label="New car" vehicle={handover.incomingVehicle} />
          {active && handover.expiresAt && (
            <p className="text-footnote text-text-3">Finish before {formatLagosDateTime(handover.expiresAt)}</p>
          )}
        </div>

        {active ? (
          <>
            <SectionHeader>What to do</SectionHeader>
            {side === "OUTGOING" ? (
              <OutgoingSteps handover={handover} actions={actions} now={now} />
            ) : (
              <IncomingSteps handover={handover} actions={actions} />
            )}
          </>
        ) : (
          <div role="status" className="card mb-4 p-4">
            <p className="text-callout text-text-2">{closedMessage(handover, status, side)}</p>
          </div>
        )}

        <div className="mt-6 space-y-3">
          {status === "COMPLETED" && side === "INCOMING" && (
            <Button onClick={() => router.push(`/trip/${encodeURIComponent(handover.tripId)}`)}>View trip</Button>
          )}
          {(active || status === "BLOCKED" || status === "EXPIRED") && (
            <Button variant="ghost" size="md" onClick={() => setCancelOpen(true)}>
              Cancel handover
            </Button>
          )}
        </div>
      </div>
      <CancelSheet open={cancelOpen} onClose={() => setCancelOpen(false)} actions={actions} />
    </Screen>
  );
};
