"use client";

import { useEffect, useRef } from "react";

import { AiFeedbackCard, type AiFeedbackTone } from "@/components/checklist/AiFeedbackCard";
import { ITEM_WORDS, PhotoHelpCard, SIDE_WORDS, problemText, type PhotoProblem } from "@/components/checklist/PhotoHelpCard";
import type { AskSupportIssue } from "@/components/checklist/AskSupportSheet";
import {
  useDashboardReading,
  usePhotoCheck,
  usePhotoInsight,
  useStartPhotoCheck,
  useStartPhotoInsight,
} from "@/lib/api/hooks/useChecklistAi";
import type { ChecklistType, ExteriorSide, PhotoCheck, PhotoInsight, PhotoInsightKind } from "@/lib/api/types";

/** How a finished analysis should read. */
export const insightTone = (insight: PhotoInsight): AiFeedbackTone => {
  if (insight.status === "PROCESSING") return "processing";
  if (insight.status === "FAILED") return "failed";

  switch (insight.verdict) {
    case "PROBLEM":
      return "failed";
    case "ATTENTION":
    case "UNUSABLE":
      return "attention";
    default:
      return "good";
  }
};

const VERDICT_TONE: Record<string, AiFeedbackTone> = {
  OK: "good",
  ATTENTION: "attention",
  PROBLEM: "attention",
  UNUSABLE: "attention",
};

/** Shared by the notes: retake, and what to send when the driver taps "Ask support". */
type HelpProps = {
  /** e.g. "Front photo"; names the photo in the support chat. */
  stepLabel?: string;
  onRetake?: () => void;
  onAskSupport?: (issue: AskSupportIssue) => void;
};

const askFor = (
  onAskSupport: HelpProps["onAskSupport"],
  checklistType: ChecklistType,
  stepLabel: string,
  problem: PhotoProblem,
  imageUrl?: string | null,
) =>
  onAskSupport
    ? () =>
        onAskSupport({
          checklistType: checklistType === "POST_TRIP" ? "POST_TRIP" : "PRE_TRIP",
          stepLabel,
          imageUrl: imageUrl ?? undefined,
          appMessage: problemText(problem),
        })
    : undefined;

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The driver must act on an exterior photo only when it can't be used or shows the wrong side. */
export const sidePhotoProblem = (check: PhotoCheck, side: ExteriorSide): PhotoProblem | null => {
  if (check.status !== "COMPLETED") return null;
  const what = SIDE_WORDS[side];
  if (check.outcome === "WRONG_SIDE") {
    return {
      title: "Wrong side of the car",
      message: `This photo does not show the ${what}. Please take a photo of the ${what}.`,
      tip: check.retakeAdvice,
    };
  }
  if (check.outcome === "UNUSABLE_PHOTO" || check.photoUsable === false) {
    return {
      title: "We can't use this photo",
      message: `We can't see the ${what} clearly. Stand back so all of it fits in the photo, in good light, and take it again.`,
      tip: check.retakeAdvice,
    };
  }
  return null;
};

/** The driver must act on a health photo, damage close-up or selfie only when it's unusable, wrong, or shows a problem. */
export const insightProblem = (insight: PhotoInsight, kind: PhotoInsightKind, label?: string): PhotoProblem | null => {
  if (insight.status !== "COMPLETED") return null;
  const what = kind === "ACCESSORY" && label ? label.toLowerCase() : ITEM_WORDS[kind];
  if (kind === "DRIVER_SELFIE") {
    if (insight.identityMatch === "NO_FACE" || insight.verdict === "UNUSABLE") {
      return {
        title: "We can't see your face",
        message: "Look straight at the camera, stand where there is good light, and remove sunglasses or face covering. Then take the selfie again.",
        tip: insight.retakeAdvice,
      };
    }
    if (insight.identityMatch === "NO_MATCH") {
      return {
        title: "This selfie doesn't look like your profile photo",
        message: "Please take the selfie again. If it is really you, tap Ask support.",
      };
    }
    return null;
  }
  if (insight.verdict === "UNUSABLE") {
    return {
      title: "We can't use this photo",
      message: `We can't see the ${what} clearly, or this is not the ${what}. Please take the photo again, closer and in good light.`,
      tip: insight.retakeAdvice,
    };
  }
  if (insight.verdict === "PROBLEM") {
    return {
      title: `${capitalise(what)}: there may be a problem`,
      message: insight.recommendation ?? insight.findings[0] ?? "Please tell support so they can check it.",
    };
  }
  return null;
};

/** The AI's check of one exterior side. Shows nothing unless the driver has to fix the photo. Starts once per photo. */
export const SidePhotoCheck = ({
  imageUrl,
  side,
  checklistType,
  trackerId,
  vehicleId,
  stepLabel,
  onRetake,
  onAskSupport,
}: {
  imageUrl?: string;
  side: ExteriorSide;
  checklistType: ChecklistType;
  trackerId?: string;
  vehicleId?: string;
} & HelpProps) => {
  const started = useRef(new Set<string>());
  const start = useStartPhotoCheck();
  const check = usePhotoCheck(imageUrl);
  const { mutate } = start;

  useEffect(() => {
    if (!imageUrl || started.current.has(imageUrl)) return;
    started.current.add(imageUrl);
    mutate({ checklistType, side, imageUrl, checklistTrackerId: trackerId, vehicleId });
  }, [checklistType, imageUrl, mutate, side, trackerId, vehicleId]);

  const result = check.data;
  if (!imageUrl || !result) return null;
  const problem = sidePhotoProblem(result, side);
  if (!problem) return null;

  return (
    <PhotoHelpCard
      problem={problem}
      onRetake={onRetake}
      onAskSupport={askFor(onAskSupport, checklistType, stepLabel ?? `${capitalise(SIDE_WORDS[side])} photo`, problem, imageUrl)}
    />
  );
};

/**
 * The AI's read of one health photo, accessory, damage close-up or selfie. With problemsOnly (the default) it
 * shows nothing unless the driver has to act; otherwise good results show too.
 */
export const PhotoInsightNote = ({
  imageUrl,
  kind,
  label,
  checklistType,
  trackerId,
  problemsOnly = true,
  stepLabel,
  onRetake,
  onAskSupport,
}: {
  imageUrl?: string;
  kind: PhotoInsightKind;
  label?: string;
  checklistType: ChecklistType;
  trackerId?: string;
  problemsOnly?: boolean;
} & HelpProps) => {
  const started = useRef(new Set<string>());
  const start = useStartPhotoInsight();
  const insight = usePhotoInsight(imageUrl, kind);
  const { mutate } = start;

  useEffect(() => {
    if (!imageUrl || started.current.has(imageUrl)) return;
    started.current.add(imageUrl);
    mutate({ checklistType, checklistTrackerId: trackerId, imageUrl, kind, label });
  }, [checklistType, imageUrl, kind, label, mutate, trackerId]);

  const result = insight.data;
  if (!imageUrl || !result) return null;

  const problem = insightProblem(result, kind, label);
  if (problem) {
    return (
      <PhotoHelpCard
        problem={problem}
        onRetake={onRetake}
        onAskSupport={askFor(onAskSupport, checklistType, stepLabel ?? label ?? `${capitalise(ITEM_WORDS[kind])} photo`, problem, imageUrl)}
      />
    );
  }
  if (problemsOnly) return null;

  const tone: AiFeedbackTone =
    result.status === "PROCESSING" ? "processing" : result.status === "FAILED" ? "failed" : VERDICT_TONE[result.verdict ?? "OK"] ?? "good";
  return (
    <AiFeedbackCard
      tone={tone}
      compact
      headline={result.status === "PROCESSING" ? "Checking this photo…" : result.headline}
      feedback={result.status === "PROCESSING" ? undefined : (result.recommendation ?? result.findings[0])}
    />
  );
};

/** The AI's read of the dashboard photo: odometer and fuel checked against the car's last reading. */
export const DashboardReadingNote = ({
  trackerId,
  checklistType,
  onAskSupport,
}: {
  trackerId?: string;
  checklistType: ChecklistType;
} & Pick<HelpProps, "onAskSupport">) => {
  const reading = useDashboardReading(trackerId, checklistType).data;

  if (!reading) return null;

  if (reading.status === "COMPLETED" && reading.needsReview) {
    const problem: PhotoProblem = {
      title: "Check the km and fuel",
      message:
        "We could not read them clearly from the dashboard photo. Look at the numbers and fix them if they are wrong, or take the dashboard photo again with the car switched on.",
      tip: reading.feedback,
    };
    return <PhotoHelpCard problem={problem} onAskSupport={askFor(onAskSupport, checklistType, "Dashboard photo", problem, reading.imageUrl)} />;
  }

  const tone: AiFeedbackTone =
    reading.status === "PROCESSING" ? "processing" : reading.status === "FAILED" ? "failed" : reading.needsReview ? "attention" : "good";

  return (
    <AiFeedbackCard
      tone={tone}
      headline={reading.status === "PROCESSING" ? "Reading your dashboard…" : reading.headline}
      feedback={reading.status === "PROCESSING" ? undefined : reading.feedback}
    />
  );
};
