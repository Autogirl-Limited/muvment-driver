"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { Handover, HandoverCode } from "@/lib/api/handoverTypes";
import type { useHandoverActions } from "@/lib/api/hooks/useHandovers";
import { clearHandoverCode, readHandoverCode, saveHandoverCode } from "@/lib/handover/handoverCode";
import { formatClock, parseLagosMs } from "@/lib/utils/lagosTime";
import { useToast } from "@/providers/ToastProvider";

/** Outgoing driver: create the code, show it with its countdown, replace it. */
export const HandoverCodePanel = ({
  handover,
  actions,
  now,
}: {
  handover: Handover;
  actions: ReturnType<typeof useHandoverActions>;
  now: number;
}) => {
  const toast = useToast();
  const [code, setCode] = useState<HandoverCode>();
  // A code exists on the server but this phone doesn't have it.
  const [hasLostCode, setHasLostCode] = useState(false);

  useEffect(() => {
    setCode(readHandoverCode(handover.id));
  }, [handover.id]);

  const secondsLeft = code ? Math.floor(((parseLagosMs(code.expiresAt) ?? 0) - now) / 1000) : 0;
  const live = secondsLeft > 0 ? code : undefined;

  const create = async (regenerate: boolean) => {
    try {
      const next = await actions.generateCode.mutateAsync({ regenerate });
      saveHandoverCode(next);
      setCode(next);
      setHasLostCode(false);
    } catch (error) {
      const errorCode = (error as { data?: { errorCode?: string } }).data?.errorCode;
      if (!regenerate && errorCode === "INVALID_OPERATION") setHasLostCode(true);
      if (regenerate && errorCode !== "TOO_MANY_REQUESTS") {
        clearHandoverCode(handover.id);
        setCode(undefined);
      }
      toast.error("Couldn't create the code", getApiErrorMessage(error) ?? "Please try again.");
    }
  };

  const regenerate = Boolean(live) || hasLostCode;

  return (
    <div>
      {live && (
        <div className="mb-4 rounded-2xl bg-accent-soft p-4 text-center">
          <p className="text-footnote text-text-2">Read this code to {handover.incomingDriver.name ?? "the incoming driver"}</p>
          <p className="my-2 text-[40px] font-bold tracking-[0.18em] text-text">{live.code}</p>
          <p className="text-footnote text-text-3">
            Expires in {formatClock(secondsLeft).replace(/^0:/, "")} · {live.attemptsRemaining} tries allowed
          </p>
        </div>
      )}
      <Button
        variant={live ? "outline" : "primary"}
        size="md"
        loading={actions.generateCode.isPending}
        disabled={handover.canGenerateCode === false}
        onClick={() => void create(regenerate)}
      >
        {regenerate ? "Create a new code" : "Create handover code"}
      </Button>
    </div>
  );
};
