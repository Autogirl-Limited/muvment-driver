import { Car } from "lucide-react";

import type { ReportCar } from "@/hooks/useReportCar";
import { NumberPlate } from "./NumberPlate";

/** One car, big: its photo and its number plate, for the driver to compare with the real one. */
export const CarQuestion = ({ car, hint }: { car: ReportCar; hint: string }) => (
  <div className="flex flex-col items-center text-center">
    {car.imageUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={car.imageUrl} alt="" className="h-48 w-full rounded-[22px] object-cover" />
    ) : (
      <div className="flex h-36 w-full items-center justify-center rounded-[22px] bg-fill text-text-4" aria-hidden>
        <Car size={64} />
      </div>
    )}
    <div className="mt-5">
      {car.identifier && <NumberPlate plate={car.identifier} size="lg" />}
    </div>
    {car.name && <p className="mt-2.5 text-[19px] font-semibold leading-snug text-text">{car.name}</p>}
    <p className="mt-3 max-w-[300px] text-[17px] leading-snug text-text-2">{hint}</p>
  </div>
);
