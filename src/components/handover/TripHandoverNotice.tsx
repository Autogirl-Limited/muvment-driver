"use client";

import { HandoverCard } from "./HandoverBits";
import { useHandovers, useMyHandoverSide } from "@/lib/api/hooks/useHandovers";
import { getHandoverStatus, isHandoverActive } from "@/lib/handover/handover";

/**
 * The handover that matters for a trip: an open one, or a completed one that
 * moved the trip away from this driver (which makes the trip read-only).
 */
export const useTripHandover = (tripId: string) => {
  const handovers = useHandovers().data ?? [];
  const sideOf = useMyHandoverSide();
  // Newest first; cancelled, blocked and expired ones leave the trip where it was.
  const latest = handovers.find((handover) => {
    const status = getHandoverStatus(handover);
    return handover.tripId === tripId && (status === "COMPLETED" || isHandoverActive(status));
  });
  const side = sideOf(latest);
  const handedOver = latest?.status === "COMPLETED" && side === "OUTGOING";
  const show = latest && (latest.status !== "COMPLETED" || handedOver);

  return { handedOver, notice: show ? <div className="mb-6"><HandoverCard handover={latest} side={side} /></div> : null };
};
