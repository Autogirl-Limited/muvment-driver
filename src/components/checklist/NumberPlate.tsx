const SIZES = {
  md: "rounded-[7px] border-2 px-2.5 py-0.5 text-[20px]",
  lg: "rounded-[10px] border-[3px] px-4 py-1 text-[32px]",
  sm: "rounded-[5px] border-2 px-2 text-[16px]",
};

/**
 * A licence plate drawn like the one on the car, so the driver can hold the
 * phone next to it and compare. White in dark mode too, like the real thing.
 */
export const NumberPlate = ({ plate, size = "md" }: { plate: string; size?: keyof typeof SIZES }) => (
  <span
    className={`inline-block whitespace-nowrap border-[#1d3f8f] bg-white font-bold leading-tight tracking-[0.04em] text-[#1d3f8f] tabular-nums ${SIZES[size]}`}
  >
    {plate.trim().toUpperCase()}
  </span>
);
