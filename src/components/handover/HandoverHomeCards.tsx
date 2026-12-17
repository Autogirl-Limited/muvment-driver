"use client";

import { useHandovers, useMyHandoverSide } from "@/lib/api/hooks/useHandovers";
import { getHandoverStatus, isHandoverActive } from "@/lib/handover/handover";

import { HandoverCard } from "./HandoverBits";

/** Home: handovers waiting on this driver. Renders nothing when there are none. */
export const HandoverHomeCards = () => {
  const handovers = useHandovers().data ?? [];
  const sideOf = useMyHandoverSide();
  const open = handovers.filter((handover) => isHandoverActive(getHandoverStatus(handover)));

  if (open.length === 0) return null;

  return (
    <section className="mb-5 space-y-3 px-5" aria-label="Handovers">
      <p className="text-eyebrow text-text-3">Handovers</p>
      {open.map((handover) => (
        <HandoverCard key={handover.id} handover={handover} side={sideOf(handover)} />
      ))}
    </section>
  );
};
