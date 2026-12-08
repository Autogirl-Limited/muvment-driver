"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { storage } from "@/lib/utils/storage";

/**
 * Handover reports use the normal checklist screens. `handoverId` travels in the
 * URL until the report exists; after that the phone remembers which tracker
 * belongs to which handover, so the later steps need no extra parameter.
 */
const key = (trackerId: string) => `handover-tracker:${trackerId}`;

export const rememberHandoverTracker = (trackerId: string, handoverId: string) =>
  storage.set(key(trackerId), handoverId);

export const useChecklistHandoverId = () => {
  const searchParams = useSearchParams();
  const fromUrl = searchParams.get("handoverId")?.trim() || undefined;
  const trackerId = searchParams.get("trackerId")?.trim() || undefined;
  const [remembered, setRemembered] = useState<string>();

  useEffect(() => {
    setRemembered(trackerId ? (storage.get(key(trackerId)) ?? undefined) : undefined);
  }, [trackerId]);

  return fromUrl ?? remembered;
};

/** What the exterior upload adds for a handover report. */
export const handoverExteriorFields = (handoverId?: string) =>
  handoverId ? { handoverId, reportType: "HANDOVER" as const } : {};
