"use client";

import { useEffect, useMemo, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Client, type IMessage, type StompSubscription } from "@stomp/stompjs";
import SockJS from "sockjs-client";
import { useQueryClient } from "@tanstack/react-query";

import { getAccessToken } from "@/lib/api/client";
import { CHECKLIST_AI_QUERY_KEY } from "@/lib/api/hooks/useChecklistAi";
import { USER_NOTIFICATIONS_QUERY_KEY, upsertLoadedNotification } from "@/lib/api/hooks/useNotifications";
import {
  CHECKLIST_TRACKERS_QUERY_KEY,
  POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY,
  PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY,
  TODAY_CHECKLIST_QUERY_KEY,
} from "@/lib/api/hooks/usePreRideChecklist";
import { refreshTripQueries } from "@/lib/api/hooks/useTrips";
import { MAINTENANCE_QUERY_KEY } from "@/lib/maintenance/maintenance";
import { rememberLiveNotification, setNotificationSocketStatus } from "@/lib/notifications/liveNotifications";
import { claimNotificationToast, toAppPath } from "@/lib/utils/notificationLinks";
import { useCurrentUser } from "@/lib/api/hooks/useUsers";
import {
  DRIVER_LIVE_TOPIC,
  createDriverLiveRefresher,
  driverLiveQueueFor,
  parseDriverLiveMessage,
} from "@/lib/live/driverLiveUpdates";
import type { NotificationPriority, NotificationType, UserNotification } from "@/lib/api/types";
import { useToast } from "@/providers/ToastProvider";
import {
  SUPPORT_CONVERSATION_QUERY_KEY,
  SUPPORT_UNREAD_QUERY_KEY,
  applySupportEvent,
  supportQueueFor,
  type SupportEvent,
} from "@/lib/support/supportChat";

const NOTIFICATION_TYPES: NotificationType[] = ["INFO", "WARNING", "ERROR", "SUCCESS"];
const NOTIFICATION_PRIORITIES: NotificationPriority[] = ["LOW", "MEDIUM", "HIGH"];
const IS_DEV = process.env.NODE_ENV === "development";

const getSockJsUrl = (rawUrl: string | undefined) => {
  const trimmedUrl = rawUrl?.trim();

  if (!trimmedUrl) {
    return undefined;
  }
  if (trimmedUrl.startsWith("wss://")) {
    return `https://${trimmedUrl.slice("wss://".length)}`;
  }
  if (trimmedUrl.startsWith("ws://")) {
    return `http://${trimmedUrl.slice("ws://".length)}`;
  }

  return trimmedUrl;
};

const deriveSockJsUrlFromApiBase = () => {
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

  if (!apiBaseUrl) {
    return undefined;
  }

  try {
    const apiUrl = new URL(apiBaseUrl);
    apiUrl.pathname = "/ws";
    apiUrl.search = "";
    apiUrl.hash = "";

    return getSockJsUrl(apiUrl.toString().replace(/\/$/, ""));
  } catch {
    return undefined;
  }
};

/** The entity name of a finished checklist AI job. */
const CHECKLIST_AI_ENTITY = "ChecklistAnalysis";
/** The ops team voided a pilot report: it is owed again. */
const CHECKLIST_VOID_ENTITY = "ChecklistVoid";
const isChecklistPath = (path: string | null | undefined) =>
  Boolean(path && (path.startsWith("/checklist") || path.startsWith("/post-ride-checklist")));

const WS_URL = getSockJsUrl(process.env.NEXT_PUBLIC_WS_URL) ?? deriveSockJsUrlFromApiBase();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const getString = (source: Record<string, unknown>, key: string): string | undefined => {
  const value = source[key];

  return typeof value === "string" && value.trim() ? value : undefined;
};

const getNullableString = (source: Record<string, unknown>, key: string): string | null | undefined =>
  source[key] === null ? null : getString(source, key);

const getBoolean = (source: Record<string, unknown>, key: string, fallback: boolean) =>
  typeof source[key] === "boolean" ? (source[key] as boolean) : fallback;

const normalizeNotification = (payload: unknown): UserNotification | undefined => {
  if (!isRecord(payload)) {
    return undefined;
  }

  const id = getString(payload, "id");
  const title = getString(payload, "title");
  const message = getString(payload, "message");

  if (!id || !title || !message) {
    return undefined;
  }

  const createdAtRaw = payload.createdAt;
  const createdAt =
    typeof createdAtRaw === "string" && !Number.isNaN(new Date(createdAtRaw).getTime())
      ? createdAtRaw
      : new Date().toISOString();

  return {
    actionUrl: getNullableString(payload, "actionUrl") ?? null,
    createdAt,
    entityId: getNullableString(payload, "entityId") ?? null,
    entityName: getNullableString(payload, "entityName") ?? null,
    id,
    isDeleted: getBoolean(payload, "isDeleted", false),
    isRead: getBoolean(payload, "isRead", false),
    message,
    priority: NOTIFICATION_PRIORITIES.includes(payload.priority as NotificationPriority)
      ? (payload.priority as NotificationPriority)
      : "LOW",
    title,
    type: NOTIFICATION_TYPES.includes(payload.type as NotificationType)
      ? (payload.type as NotificationType)
      : "INFO",
    updatedAt: getNullableString(payload, "updatedAt") ?? null,
  };
};

const parseSocketMessage = (message: IMessage): UserNotification | undefined => {
  try {
    return normalizeNotification(JSON.parse(message.body));
  } catch {
    return undefined;
  }
};

/** Subscribes to the per-user STOMP queue and surfaces new notifications as banners. */
export function NotificationSocketBridge() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const currentUserQuery = useCurrentUser();
  const userId = currentUserQuery.data?.data.userId;
  const subscriptionDestination = useMemo(
    () => (userId ? `/user/${userId}/queue/notifications` : undefined),
    [userId],
  );

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (!WS_URL || !subscriptionDestination) {
      return;
    }

    let subscription: StompSubscription | undefined;
    let liveSubscriptions: StompSubscription[] = [];
    let isActive = true;
    let hasConnected = false;
    // Live data: the server says what changed (trips, pilot reports, payments...) and we refetch it.
    const live = createDriverLiveRefresher(queryClient);
    const onLiveFrame = (message: IMessage) => {
      const update = parseDriverLiveMessage(message.body);
      if (update) live.apply(update);
    };

    const client = new Client({
      webSocketFactory: () => new SockJS(WS_URL),
      reconnectDelay: 5000,
      heartbeatIncoming: 4000,
      heartbeatOutgoing: 4000,
      debug: () => undefined,
      beforeConnect: () => {
        const accessToken = getAccessToken();

        if (!accessToken) {
          void client.deactivate();
          return;
        }

        client.connectHeaders = { Authorization: `Bearer ${accessToken}` };
      },
      onConnect: () => {
        if (!isActive) {
          return;
        }

        setNotificationSocketStatus("connected");

        // Back after a drop: anything sent meanwhile was missed, so refresh it all once.
        if (hasConnected) {
          live.refreshAll();
          void queryClient.invalidateQueries({ queryKey: SUPPORT_CONVERSATION_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: SUPPORT_UNREAD_QUERY_KEY });
        }
        hasConnected = true;
        if (userId) {
          liveSubscriptions = [
            client.subscribe(driverLiveQueueFor(userId), onLiveFrame),
            client.subscribe(DRIVER_LIVE_TOPIC, onLiveFrame),
            // Support chat: replies from the support team, typing, "seen", case closed.
            client.subscribe(supportQueueFor(userId), (frame) => {
              let event: SupportEvent;
              try {
                event = JSON.parse(frame.body) as SupportEvent;
              } catch {
                return;
              }
              const announce = applySupportEvent(queryClient, event);
              if (announce && document.visibilityState === "visible" && !pathnameRef.current?.startsWith("/messages")) {
                const what =
                  announce.kind === "IMAGE" ? "📷 Photo" : announce.kind === "VIDEO" ? "🎥 Video" : announce.kind === "AUDIO" ? "🎤 Voice message" : announce.body ?? "";
                toast.show({
                  type: "info",
                  title: `${(announce.senderName ?? "Support").split(" ")[0]} from Support`,
                  message: what,
                  onPress: () => router.push("/messages"),
                });
              }
            }),
          ];
        }

        subscription = client.subscribe(subscriptionDestination, (message) => {
          const notification = parseSocketMessage(message);

          if (!notification) {
            return;
          }

          if (notification.isDeleted) {
            return;
          }

          rememberLiveNotification(notification);
          upsertLoadedNotification(queryClient, notification);

          // An AI result for the checklist: refresh it now instead of waiting for the next poll.
          // The checklist screens show the result themselves, so only toast it elsewhere.
          const isChecklistResult = notification.entityName === CHECKLIST_AI_ENTITY;
          if (isChecklistResult) {
            void queryClient.invalidateQueries({ queryKey: CHECKLIST_AI_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY });
          }

          // A voided report: refresh Home's reports and the checklist screens so it shows as owed again.
          if (notification.entityName === CHECKLIST_VOID_ENTITY) {
            void queryClient.invalidateQueries({ queryKey: TODAY_CHECKLIST_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: CHECKLIST_TRACKERS_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY });
          }

          // Ride timer news ("Booking extended", "Ride started automatically", ...):
          // refresh the trip so the counter, status and paid extension update now.
          if (notification.entityName === "Trip") {
            refreshTripQueries(queryClient, notification.entityId);
          }

          // The team updated a maintenance request: refresh Home's card and the request screens.
          if (notification.entityName === "VehicleMaintenanceRequest") {
            void queryClient.invalidateQueries({ queryKey: MAINTENANCE_QUERY_KEY });
          }

          // A push for the same notification may already have shown it.
          if (
            !(isChecklistResult && isChecklistPath(pathnameRef.current)) &&
            !notification.isRead &&
            document.visibilityState === "visible" &&
            claimNotificationToast(notification.id)
          ) {
            const path = toAppPath(notification.actionUrl);

            toast.show({
              type: notification.type === "ERROR" || notification.priority === "HIGH" ? "error" : "success",
              title: notification.title,
              message: notification.message,
              onPress: path ? () => router.push(path) : undefined,
            });
          }
        });
      },
      onWebSocketClose: () => setNotificationSocketStatus("disconnected"),
      onStompError: (frame) => {
        if (IS_DEV) {
          console.warn("[notifications:socket] STOMP error", frame.headers.message);
        }
      },
    });

    setNotificationSocketStatus("connecting");
    client.activate();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void queryClient.invalidateQueries({ queryKey: USER_NOTIFICATIONS_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: SUPPORT_UNREAD_QUERY_KEY });
        // A phone may pause the socket while the app is in the background: catch up on return.
        live.refreshAll();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      isActive = false;
      setNotificationSocketStatus("idle");
      document.removeEventListener("visibilitychange", onVisibility);
      subscription?.unsubscribe();
      liveSubscriptions.forEach((s) => s.unsubscribe());
      live.cancel();
      void client.deactivate();
    };
  }, [queryClient, router, subscriptionDestination, toast, userId]);

  return null;
}
