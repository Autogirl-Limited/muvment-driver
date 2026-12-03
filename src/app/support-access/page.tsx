"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { Headset } from "lucide-react";

import { Spinner } from "@/components/ui/Spinner";
import { apiFetchClient } from "@/lib/api/client";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { ApiResponse } from "@/lib/api/types";
import { clearOfflineCache } from "@/lib/offline/queryPersistence";
import {
  setSupportAccessUntil,
  SUPPORT_ACCESS_REDEEM_PATH,
  type SupportAccessRedeemResponse,
} from "@/lib/support/supportAccess";
import { stopTripTracking } from "@/lib/tracking/tripLocationTracker";

/**
 * Where "Access Driver Account" in the admin portal lands. The one-time code is exchanged here, in the browser
 * (the backend accepts a driver link only from this app's origin), for a one-hour token; then the admin is signed
 * into the driver's account. Nothing is sent to the driver.
 */
function SupportAccessInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const code = searchParams.get("code")?.trim() ?? "";
  const started = useRef(false);
  const [error, setError] = useState<string | null>(code ? null : "This link has no access code.");

  useEffect(() => {
    if (!code || started.current) return;
    started.current = true;

    void (async () => {
      try {
        // Whatever this browser held before (another sign-in) must not leak into the support session.
        await stopTripTracking().catch(() => undefined);
        await clearOfflineCache(queryClient).catch(() => undefined);

        const response = await apiFetchClient.post<ApiResponse<SupportAccessRedeemResponse>>(
          SUPPORT_ACCESS_REDEEM_PATH,
          { code, accountType: "DRIVER" },
        );
        const data = response.data.data;
        if (!data?.accessToken) throw new Error("The server did not open the account. Please try again.");

        const expiresAt = Date.parse(data.expiresAt);
        // Before signing in, so nothing that starts with the session treats this browser as the driver's phone.
        setSupportAccessUntil(Number.isFinite(expiresAt) ? expiresAt : Date.now() + 60 * 60 * 1000);

        const result = await signIn("support-access", {
          redirect: false,
          accessToken: data.accessToken,
          adminName: data.adminName ?? "",
          firstName: data.firstName ?? "",
          lastName: data.lastName ?? "",
          email: data.email ?? "",
        });
        if (!result || result.error) {
          setSupportAccessUntil(null);
          throw new Error("Could not sign in to the driver's account. Open a new link from the admin portal.");
        }

        router.replace("/home");
        router.refresh();
      } catch (e) {
        setError(getApiErrorMessage(e) ?? (e instanceof Error ? e.message : "Something went wrong."));
      }
    })();
  }, [code, queryClient, router]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-6">
      <div className="card anim-scale-in w-full max-w-sm p-8 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <Headset size={28} />
        </div>
        {error ? (
          <>
            <h1 className="text-title-2 text-text">Couldn&apos;t open the account</h1>
            <p className="text-callout mt-2 text-text-2">{error}</p>
            <p className="text-caption mt-4 text-text-3">
              Support links work once, within two minutes, and only in the Muvment driver app. Go back to the driver
              in the admin portal and choose Access Driver Account again.
            </p>
          </>
        ) : (
          <>
            <h1 className="text-title-2 text-text">Opening the driver&apos;s account</h1>
            <p className="text-callout mt-2 text-text-2">Support access, for one hour.</p>
            <div className="mt-6 flex justify-center text-accent">
              <Spinner size={24} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function SupportAccessPage() {
  return (
    <Suspense fallback={null}>
      <SupportAccessInner />
    </Suspense>
  );
}
