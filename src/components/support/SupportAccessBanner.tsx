"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { Headset } from "lucide-react";

import { AlertDialog } from "@/components/ui/Dialog";
import { clearOfflineCache } from "@/lib/offline/queryPersistence";
import { endSupportAccessOnServer, setSupportAccessUntil } from "@/lib/support/supportAccess";

/** Set on <html> to the banner's height; every screen starts below it (see the h-app utility). */
const HEIGHT_VAR = "--support-banner-h";

const remaining = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * Shown while an admin is in this driver's account through support access: whose account, which admin, the time
 * left, and a button to end it (after a confirmation). When the hour is up the admin is signed out.
 *
 * A full-width strip pinned to the very top of the screen, above every header, publishing its height so nothing
 * sits under it. Fixed colours, so the dark theme doesn't make it unreadable.
 */
export const SupportAccessBanner = () => {
  const { data: session } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const support = session?.supportAccess;
  const expiresAt = support?.expiresAt ?? 0;
  const active = Boolean(support) && expiresAt > 0;

  const [now, setNow] = useState(() => Date.now());
  // The countdown depends on the clock, so draw it only in the browser (no server/client mismatch).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const endingRef = useRef(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  const end = useCallback(
    async (expired: boolean) => {
      if (endingRef.current) return;
      endingRef.current = true;
      setEnding(true);
      // After the hour the token is already dead; only an early end needs telling the server.
      if (!expired) await endSupportAccessOnServer();
      await clearOfflineCache(queryClient).catch(() => undefined);
      setSupportAccessUntil(null);
      await signOut({ redirect: false });
      router.replace("/login?support_access=ended");
      router.refresh();
    },
    [queryClient, router],
  );

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  useEffect(() => {
    if (active && now >= expiresAt) void end(true);
  }, [active, end, expiresAt, now]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = bannerRef.current;
    if (!active || !mounted || !el) {
      root.style.removeProperty(HEIGHT_VAR);
      return;
    }
    const apply = () => root.style.setProperty(HEIGHT_VAR, `${el.offsetHeight}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty(HEIGHT_VAR);
    };
  }, [active, mounted]);

  if (!active || !mounted) return null;

  const driverName =
    [session?.user?.firstName, session?.user?.lastName].filter(Boolean).join(" ") ||
    session?.user?.email ||
    "this driver";
  const adminName = support?.adminName;
  const left = expiresAt - now;
  const almostOver = left <= 5 * 60 * 1000;

  return (
    <>
      <div
        ref={bannerRef}
        role="status"
        className="fixed inset-x-0 top-0 z-[60] w-full border-b border-[#DD900D]/40 bg-[#FBE2B7] text-[#1D1D1D]"
        style={{ paddingTop: "var(--safe-top)" }}
      >
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2 sm:gap-3 sm:px-5">
          <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3A218] sm:flex">
            <Headset size={16} aria-hidden="true" />
          </span>

          <p className="min-w-0 flex-1 text-[12px] leading-snug sm:text-[14px]">
            <span className="font-semibold">Support access</span>
            <span className="hidden sm:inline">: </span>
            <span className="hidden md:inline">you are in </span>
            <span className="sm:hidden"> · </span>
            <span className="font-semibold [overflow-wrap:anywhere]">{driverName}</span>
            <span className="hidden sm:inline">&apos;s driver account</span>
            {adminName && (
              <span className="hidden lg:inline">
                {" "}
                as <span className="font-semibold">{adminName}</span>
              </span>
            )}
            <span className="hidden md:inline">.</span>
          </p>

          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums sm:text-[14px] ${
              almostOver ? "bg-[#E61C1C] text-[#FFFFFF]" : "bg-[#F3A218] text-[#1D1D1D]"
            }`}
            title="Time left in this support session"
          >
            <span className="sr-only sm:not-sr-only">Ends in </span>
            {remaining(left)}
          </span>

          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={ending}
            aria-label="End support session"
            className="shrink-0 whitespace-nowrap rounded-lg bg-[#1D1D1D] px-2.5 py-1.5 text-[12px] font-medium text-[#FFFFFF] disabled:opacity-60 sm:px-3"
          >
            <span className="sm:hidden">End</span>
            <span className="hidden sm:inline">End support session</span>
          </button>
        </div>
      </div>

      <AlertDialog
        open={confirmOpen}
        onClose={() => !ending && setConfirmOpen(false)}
        onConfirm={() => void end(false)}
        title="End support session?"
        message={`You'll be signed out of ${driverName}'s account. To help them again, open a new link from the admin portal.`}
        confirmText="End session"
        confirmVariant="danger"
        confirmLoading={ending}
      />
    </>
  );
};
