"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { toReportCar, type ReportCar } from "@/hooks/useReportCar";
import { useFindReportVehicles } from "@/lib/api/hooks/usePreRideChecklist";
import { SUPPORT_CHAT_ENABLED } from "@/lib/support/supportFlags";
import { CallDispatcher } from "./CallDispatcher";
import { VehicleChoice } from "./VehicleChoice";

/** Every plate carries at least this many digits in a row: KSF-758HL. */
const DIGITS = 3;

/** "My car is not here": the driver types the numbers on the plate and taps the car that comes up. */
export const FindCarByPlate = ({
  onAskSupport,
  onSelect,
}: {
  onAskSupport: (typed: string) => void;
  onSelect: (car: ReportCar) => void;
}) => {
  const [digits, setDigits] = useState("");
  const isComplete = digits.length >= DIGITS;
  const search = useFindReportVehicles(isComplete ? digits : "");
  const cars = (search.data ?? []).map(toReportCar);

  const input = useRef<HTMLInputElement>(null);
  const hasFound = isComplete && !search.isFetching && cars.length > 0;

  // Close the keyboard once there is something to tap: it would cover the cars.
  useEffect(() => {
    if (hasFound) input.current?.blur();
  }, [hasFound]);

  return (
    <div>
      <div className="flex flex-col items-center rounded-[20px] bg-fill px-4 py-4 text-center">
        <p className="text-[16px] font-medium text-text-2">Type only the numbers</p>
        <span
          aria-hidden
          className="mt-2 inline-block rounded-[10px] border-[3px] border-[#1d3f8f] bg-white px-4 py-1 text-[28px] font-bold leading-tight tracking-[0.04em] text-[#1d3f8f]/35"
        >
          ABC-<span className="rounded-[4px] bg-[#ffe08a] px-1 text-[#1d3f8f]">123</span>DE
        </span>
      </div>

      <input
        ref={input}
        value={digits}
        onChange={(event) => setDigits(event.target.value.replace(/\D/g, "").slice(0, 4))}
        inputMode="numeric"
        autoComplete="off"
        aria-label="Numbers on the number plate"
        placeholder="Tap here"
        className="mt-4 h-[76px] w-full rounded-[20px] border-2 border-border-strong bg-surface text-center text-[40px] font-bold tracking-[0.2em] text-text outline-none placeholder:text-[22px] placeholder:font-semibold placeholder:tracking-normal placeholder:text-text-3 focus:border-accent"
      />

      <div className="mt-5" aria-live="polite">
        {isComplete && search.isFetching && (
          <p className="flex items-center justify-center gap-2 text-[17px] text-text-2">
            <Spinner size={20} /> Looking for your car...
          </p>
        )}
        {isComplete && !search.isFetching && search.isError && (
          <div className="text-center">
            <p className="text-[17px] leading-snug text-text">No internet. Check your network, then try again.</p>
            <Button className="mt-3" variant="secondary" onClick={() => void search.refetch()}>
              Try again
            </Button>
          </div>
        )}
        {hasFound && (
          <>
            <p className="mb-3 text-[19px] font-bold text-text">{cars.length === 1 ? "Tap your car" : "Tap the one that is your car"}</p>
            <VehicleChoice cars={cars} onSelect={onSelect} />
          </>
        )}
        {isComplete && !search.isFetching && search.isSuccess && cars.length === 0 && (
          <p role="alert" className="rounded-[18px] bg-warning-soft p-4 text-center text-[17px] font-semibold leading-snug text-warning-text">
            We can&apos;t find {digits}. Look at the plate again and type the numbers.
          </p>
        )}
      </div>

      {!SUPPORT_CHAT_ENABLED && isComplete && search.isSuccess && !search.isFetching && cars.length === 0 && (
        <CallDispatcher>Still can’t find it? Call your dispatcher.</CallDispatcher>
      )}
      {SUPPORT_CHAT_ENABLED && (
        <button
          type="button"
          onClick={() => onAskSupport(digits)}
          className="pressable mt-6 flex min-h-12 w-full items-center justify-center gap-2 text-[17px] font-semibold text-accent"
        >
          <MessageCircle size={20} /> Ask support for help
        </button>
      )}
    </div>
  );
};
