"use client";

import { useEffect } from "react";
import { signOut, useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";

import {
  setAccessToken,
  setRefreshHandler,
  setUnauthorizedHandler,
} from "@/lib/api/client";
import { clearOfflineCache } from "@/lib/offline/queryPersistence";
import { removePushSubscription } from "@/lib/push/webPush";
import { setSupportAccessUntil } from "@/lib/support/supportAccess";

/**
 * Bridges the NextAuth session into the plain fetch client:
 * - keeps the current access token available synchronously,
 * - on a 401 asks NextAuth to refresh (jwt callback hits /auth/refresh-token),
 * - signs the driver out when refreshing is no longer possible,
 * - marks support access (an admin in this account) so this browser doesn't act as the driver's phone, and
 *   signs the admin out when its hour is up.
 */
export const SessionTokenSync = () => {
  const { data: session, status, update } = useSession();
  const queryClient = useQueryClient();
  const accessToken = session?.accessToken;
  const sessionError = session?.error;
  const supportUntil = session?.supportAccess?.expiresAt;
  const isSupport = Boolean(session?.supportAccess);

  useEffect(() => {
    if (status === "loading") return;
    setSupportAccessUntil(status === "authenticated" && supportUntil ? supportUntil : null);
  }, [status, supportUntil]);

  useEffect(() => {
    setAccessToken(accessToken);
  }, [accessToken]);

  useEffect(() => {
    setRefreshHandler(async () => {
      const updated = await update({ refresh: true });

      if (!updated || updated.error || !updated.accessToken) {
        return undefined;
      }

      return updated.accessToken;
    });

    setUnauthorizedHandler(() => {
      void clearOfflineCache(queryClient);
      // The token is gone, so only unsubscribe locally; the backend drops dead endpoints.
      void removePushSubscription({ notifyServer: false });
      void signOut({ callbackUrl: "/login" });
    });

    return () => {
      setRefreshHandler(undefined);
      setUnauthorizedHandler(undefined);
    };
  }, [queryClient, update]);

  useEffect(() => {
    if (status === "authenticated" && sessionError === "RefreshFailed") {
      void clearOfflineCache(queryClient);
      if (isSupport) {
        setSupportAccessUntil(null);
        void signOut({ callbackUrl: "/login?support_access=ended" });
        return;
      }
      void removePushSubscription({ notifyServer: false });
      void signOut({ callbackUrl: "/login" });
    }
  }, [isSupport, queryClient, sessionError, status]);

  return null;
};
