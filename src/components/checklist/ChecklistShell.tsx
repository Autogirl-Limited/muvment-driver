"use client";

import type { ReactNode } from "react";

import { BackButton } from "@/components/ui/BackButton";
import { NavBar, Screen } from "@/components/ui/Screen";
import { handoverRoute } from "@/lib/handover/handover";
import { useChecklistHandoverId } from "@/lib/handover/handoverChecklist";
import { Banner, ChecklistFooter } from "./ChecklistFooter";
import { StepIndicator } from "./StepIndicator";
import type { ButtonProps } from "@/components/ui/Button";

interface ChecklistShellProps {
  currentStep: number;
  totalSteps?: number;
  onStepPress?: (step: number) => void;
  /** Steps are not locked: the stepper may jump ahead. */
  allowForward?: boolean;
  title: string;
  banner?: string;
  children: ReactNode;
  /** None when the screen's own buttons move the driver on. */
  footer?: ButtonProps;
  /** A second choice under the main button. */
  secondary?: ButtonProps;
  /** Back to the screen before inside this step, instead of leaving the report. */
  onBack?: () => void;
  backHref?: string;
  /** Names under the step circles. Defaults to the pre-ride parts. */
  stepLabels?: string[];
}

const PRE_RIDE_LABELS = ["Car", "Exterior", "Interior", "Health"];

/** Common frame for every checklist step: back, step dots, title, warning banner, sticky footer. */
export const ChecklistShell = ({
  currentStep,
  totalSteps = 4,
  onStepPress,
  allowForward,
  title,
  banner,
  children,
  footer,
  secondary,
  onBack,
  backHref = "/home",
  stepLabels,
}: ChecklistShellProps) => {
  const handoverId = useChecklistHandoverId();

  return (
  <Screen>
    <NavBar left={<BackButton onClick={onBack} href={handoverId ? handoverRoute(handoverId) : backHref} />} />
    <div className="px-5">
      <StepIndicator
        currentStep={currentStep}
        totalSteps={totalSteps}
        onStepPress={onStepPress}
        allowForward={allowForward}
        labels={stepLabels ?? (totalSteps === PRE_RIDE_LABELS.length ? PRE_RIDE_LABELS : undefined)}
      />
      <p className="text-eyebrow mt-2 text-accent-text">
        Step {currentStep} of {totalSteps}
      </p>
      <h1 className="text-title-2 mb-4 mt-0.5 text-text">{title}</h1>
    </div>
    {banner && <Banner>{banner}</Banner>}
    <div className="anim-fade-in flex-1 px-5 pb-6">{children}</div>
    {footer && <ChecklistFooter {...footer} secondary={secondary} />}
  </Screen>
  );
};

export const ChecklistSectionTitle = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <p className={`text-eyebrow mb-3 text-text ${className}`}>{children}</p>
);
