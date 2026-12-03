"use client";

import { Camera, MessageCircle, TriangleAlert } from "lucide-react";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import type { ExteriorSide, PhotoInsightKind } from "@/lib/api/types";

/** What each photo is of, in everyday words. */
export const SIDE_WORDS: Record<ExteriorSide, string> = {
  FRONT: "front of the car",
  BACK: "back of the car",
  LEFT_SIDE: "left side of the car",
  RIGHT_SIDE: "right side of the car",
};

export const ITEM_WORDS: Record<PhotoInsightKind, string> = {
  OIL_LEVEL: "oil dipstick",
  COOLANT_LEVEL: "coolant tank",
  SAFETY_EQUIPMENT: "warning triangle and fire extinguisher",
  DAMAGE: "damage",
  ACCESSORY: "item",
  DRIVER_SELFIE: "your face",
};

export type PhotoProblem = {
  /** Short, e.g. "We can't use this photo". */
  title: string;
  /** One or two simple sentences: what is wrong and what to do. */
  message: string;
  /** The AI's own tip, when it gave one. */
  tip?: string | null;
};

/** The problem as one line, for the support chat. */
export const problemText = (p: PhotoProblem) => `${p.title}. ${p.message}`;

/**
 * A photo the driver has to fix, said simply: what's wrong, what to do, and two big buttons: take it again, or
 * ask support for help (sends the photo and this message to the Help chat).
 */
export const PhotoHelpCard = ({
  problem,
  onRetake,
  onAskSupport,
}: {
  problem: PhotoProblem;
  onRetake?: () => void;
  onAskSupport?: () => void;
}) => (
  <div role="alert" className="anim-fade-in mt-3 rounded-[18px] bg-warning-soft p-3.5 text-warning-text">
    <div className="flex items-start gap-2.5">
      <TriangleAlert size={22} className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <div className="text-[17px] font-bold leading-tight">{problem.title}</div>
        <p className="mt-1 text-[16px] leading-snug text-text">{problem.message}</p>
        {problem.tip && <p className="mt-1.5 text-[15px] leading-snug text-text-2">Tip: {problem.tip}</p>}
      </div>
    </div>
    {(onRetake || (onAskSupport && SUPPORT_CHAT_ENABLED)) && (
      <div className="mt-3 grid grid-cols-2 gap-2">
        {onRetake && (
          <button
            type="button"
            onClick={onRetake}
            className="pressable flex h-12 items-center justify-center gap-2 rounded-[14px] bg-accent text-[15px] font-semibold text-white"
          >
            <Camera size={19} /> Take again
          </button>
        )}
        {onAskSupport && SUPPORT_CHAT_ENABLED && (
          <button
            type="button"
            onClick={onAskSupport}
            className={`pressable flex h-12 items-center justify-center gap-2 rounded-[14px] bg-surface text-[15px] font-semibold text-accent shadow-[0_0_0_0.5px_var(--separator)] ${onRetake ? "" : "col-span-2"}`}
          >
            <MessageCircle size={19} /> Ask support
          </button>
        )}
      </div>
    )}
  </div>
);
