import { Car, ChevronRight } from "lucide-react";

import type { ReportCar } from "@/hooks/useReportCar";
import { formatLagosTime } from "@/lib/utils/lagosTime";
import { NumberPlate } from "./NumberPlate";

/** Why a car is offered, in the driver's words. */
const carReason = (car: ReportCar) => {
  const start = car.option?.tripStartAt ? formatLagosTime(car.option.tripStartAt) : undefined;

  switch (car.option?.source) {
    case "TRIP":
      return start ? `Your trip at ${start}` : "Your trip today";
    case "INVOICE":
      return "This booking";
    case "ASSIGNED":
      return "Your usual car";
    default:
      return undefined;
  }
};

/** Cars to tap, each with its photo and plate. Nothing is picked beforehand: the driver has to look. */
export const VehicleChoice = ({
  cars,
  disabled = false,
  onSelect,
}: {
  cars: ReportCar[];
  disabled?: boolean;
  onSelect: (car: ReportCar) => void;
}) => (
  <div className="flex flex-col gap-3">
    {cars.map((car) => (
      <button
        key={car.id}
        type="button"
        disabled={disabled}
        onClick={() => onSelect(car)}
        className="pressable flex w-full items-center gap-3.5 rounded-[20px] border-2 border-border bg-surface p-3 text-left disabled:opacity-60"
      >
        {car.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={car.imageUrl} alt="" className="h-[84px] w-[104px] shrink-0 rounded-[14px] object-cover" />
        ) : (
          <span className="flex h-[84px] w-[104px] shrink-0 items-center justify-center rounded-[14px] bg-fill text-text-4" aria-hidden>
            <Car size={36} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          {car.identifier && <NumberPlate plate={car.identifier} />}
          {car.name && <span className="mt-1.5 block text-[16px] font-semibold leading-snug text-text">{car.name}</span>}
          {carReason(car) && <span className="block text-[15px] leading-snug text-text-2">{carReason(car)}</span>}
        </span>
        <ChevronRight size={24} className="shrink-0 text-text-4" aria-hidden />
      </button>
    ))}
  </div>
);
