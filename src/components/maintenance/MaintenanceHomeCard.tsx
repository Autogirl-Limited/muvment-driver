"use client";

import Link from "next/link";
import { ChevronRight, Wrench } from "lucide-react";
import { STATUS_UI, isOpen, useMyMaintenanceRequests } from "@/lib/maintenance/maintenance";

/** Home: one tap to ask for car repair, and where an open request stands. */
export const MaintenanceHomeCard = () => {
  const list = useMyMaintenanceRequests();
  const open = (list.data ?? []).filter((r) => isOpen(r.status));
  const latest = open[0];
  return (
    <section className="mb-5 px-5" aria-label="Car maintenance">
      <Link
        href={latest ? `/maintenance/${latest.id}` : "/maintenance/new"}
        className="card pressable flex w-full items-center gap-3 border border-border p-4 text-left"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff6ed] text-[#c4320a]">
          <Wrench size={22} />
        </span>
        <span className="min-w-0 flex-1">
          {latest ? (
            <>
              <span className="text-body block font-semibold text-text">
                Car repair: {STATUS_UI[latest.status].label}
              </span>
              <span className="text-footnote block truncate text-text-3">
                {latest.categoryLabel}
                {open.length > 1 ? ` · ${open.length} open requests` : ""}
              </span>
            </>
          ) : (
            <>
              <span className="text-body block font-semibold text-text">Car needs fixing?</span>
              <span className="text-footnote block text-text-3">Tap to tell us. It takes one minute.</span>
            </>
          )}
        </span>
        <ChevronRight size={20} className="text-text-4" />
      </Link>
    </section>
  );
};
