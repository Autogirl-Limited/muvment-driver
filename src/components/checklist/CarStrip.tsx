import type { ReportCar } from "@/hooks/useReportCar";
import { NumberPlate } from "./NumberPlate";

/** The car this report is about, kept on top of the photos so the wrong one is noticed early. */
export const CarStrip = ({ car, onChange }: { car: ReportCar; onChange?: () => void }) =>
  car.identifier ? (
    <div className="mb-4 flex items-center gap-3 rounded-[16px] bg-fill py-2 pl-3 pr-1.5">
      <div className="min-w-0 flex-1">
        <span className="mr-2 text-[15px] font-medium text-text-2">Your car</span>
        <NumberPlate plate={car.identifier} size="sm" />
      </div>
      {onChange && (
        <button type="button" onClick={onChange} className="pressable min-h-11 shrink-0 px-3 text-[16px] font-semibold text-accent">
          Wrong car?
        </button>
      )}
    </div>
  ) : null;
