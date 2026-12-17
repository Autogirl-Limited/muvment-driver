"use client";

import Link from "next/link";
import { ArrowLeftRight, Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { Pill } from "@/components/ui/Badge";
import type { HandoverSide, HandoverSummary } from "@/lib/api/handoverTypes";
import { getHandoverStatus, HANDOVER_STATUS_UI, HANDOVER_TYPE_LABEL, handoverRoute } from "@/lib/handover/handover";
import { formatLagosDateTime } from "@/lib/utils/lagosTime";

/** "Handing over to Tunde" / "Taking over from Ada". */
export const handoverTitle = (handover: HandoverSummary, side?: HandoverSide) => {
  if (side === "OUTGOING") {
    const name = handover.incomingDriver.name ?? "another driver";
    return handover.status === "COMPLETED" ? `Handed over to ${name}` : `Hand over to ${name}`;
  }
  const name = handover.outgoingDriver.name ?? "another driver";
  return handover.status === "COMPLETED" ? `Taken over from ${name}` : `Take over from ${name}`;
};

export const HandoverCard = ({ handover, side }: { handover: HandoverSummary; side?: HandoverSide }) => {
  const status = HANDOVER_STATUS_UI[getHandoverStatus(handover)];

  return (
    <Link href={handoverRoute(handover.id)} className="card pressable flex w-full items-center gap-3 border border-border p-4 text-left">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
        <ArrowLeftRight size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-body block font-semibold text-text">{handoverTitle(handover, side)}</span>
        <span className="text-footnote block truncate text-text-3">
          {[HANDOVER_TYPE_LABEL[handover.type], handover.meetupLocation ?? formatLagosDateTime(handover.initiatedAt)]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <Pill tone={status.tone} className="mt-2">{status.label}</Pill>
      </span>
      <ChevronRight size={20} className="shrink-0 text-text-4" />
    </Link>
  );
};

/** One numbered step of the handover: done, current (shows its controls) or still to come. */
export const HandoverStep = ({
  number,
  title,
  detail,
  done,
  active,
  children,
}: {
  number: number;
  title: string;
  detail?: string;
  done: boolean;
  active: boolean;
  children?: ReactNode;
}) => (
  <li className={`card p-4 ${active ? "border border-accent/40" : ""}`}>
    <div className="flex items-start gap-3">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${
          done ? "bg-success text-white" : active ? "bg-accent text-white" : "bg-surface-alt text-text-3"
        }`}
        aria-label={done ? "Done" : `Step ${number}`}
      >
        {done ? <Check size={16} /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-body font-semibold ${active || done ? "text-text" : "text-text-3"}`}>{title}</p>
        {detail && <p className="text-footnote mt-0.5 text-text-3">{detail}</p>}
      </div>
    </div>
    {active && children && <div className="mt-4">{children}</div>}
  </li>
);
