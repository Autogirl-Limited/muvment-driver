"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, MessageCircle } from "lucide-react";

import { Spinner } from "@/components/ui/Spinner";
import type { ReportCar } from "@/hooks/useReportCar";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import { NumberPlate } from "./NumberPlate";

/**
 * Asks which car this is when the photos or the mileage don't match the
 * report's car. One big button per car, each with its plate; the report doesn't
 * move on until the driver taps one.
 */
export const CarCheckCard = ({
  alternatives = [],
  car,
  message,
  onAskSupport,
  onConfirm,
  onOtherCar,
  onSelect,
  saving,
}: {
  alternatives?: ReportCar[];
  car: ReportCar;
  message: string;
  onAskSupport?: () => void;
  onConfirm: () => void;
  /** None of these: find the car by its plate. */
  onOtherCar?: () => void;
  onSelect?: (car: ReportCar) => void;
  saving: boolean;
}) => {
  const card = useRef<HTMLElement>(null);
  const cars = [...alternatives, car];

  // The driver may be looking further down the page when the answer comes in.
  useEffect(() => {
    void card.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  return (
    <section ref={card} role="alert" aria-label="Check the car" className="anim-fade-in my-4 rounded-[22px] bg-warning-soft p-4">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={26} className="shrink-0 text-warning-text" />
        <div className="min-w-0">
          <p className="text-[20px] font-bold leading-tight text-warning-text">
            {alternatives.length > 0 ? "Which car is this?" : "Is this your car?"}
          </p>
          <p className="mt-1.5 text-[17px] leading-snug text-text">{message}</p>
          <p className="mt-1.5 text-[17px] leading-snug text-text">
            Look at the number plate on the car. {alternatives.length > 0 ? "Tap the same one." : "Is it the same?"}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        {cars.map((option) => (
          <button
            key={option.id ?? "car"}
            type="button"
            disabled={saving}
            onClick={() => (option === car ? onConfirm() : onSelect?.(option))}
            className="pressable flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-[18px] border-2 border-accent bg-surface px-3 py-2.5 disabled:opacity-60"
          >
            {alternatives.length === 0 && <span className="text-[17px] font-bold text-accent">Yes, this is my car</span>}
            {option.identifier && <NumberPlate plate={option.identifier} />}
            {option.name && <span className="text-[15px] font-medium leading-snug text-text-2">{option.name}</span>}
          </button>
        ))}
        {saving && (
          <p className="flex items-center justify-center gap-2 text-[16px] text-text-2">
            <Spinner size={18} /> Saving...
          </p>
        )}
        {onOtherCar && (
          <button
            type="button"
            disabled={saving}
            onClick={onOtherCar}
            className="pressable min-h-[52px] rounded-[18px] bg-surface px-3 text-[17px] font-semibold text-text disabled:opacity-60"
          >
            {alternatives.length > 0 ? "My car is not here" : "No, it is another car"}
          </button>
        )}
        {onAskSupport && SUPPORT_CHAT_ENABLED && (
          <button
            type="button"
            onClick={onAskSupport}
            className="pressable flex min-h-11 items-center justify-center gap-2 text-[16px] font-semibold text-accent"
          >
            <MessageCircle size={19} /> Ask support for help
          </button>
        )}
      </div>
    </section>
  );
};
