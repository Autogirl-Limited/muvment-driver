"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { apiFetchClient } from "@/lib/api/client";
import type { ApiResponse } from "@/lib/api/types";
import { useIsNotificationSocketLive } from "@/lib/notifications/liveNotifications";

/* ------------------------------------------------------------------ types */

export type SupportSenderType = "DRIVER" | "STAFF" | "AI" | "SYSTEM";
export type SupportMessageKind = "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "SYSTEM";
export type SupportTopic = "TRIP" | "PILOT_REPORT" | "PAYMENT" | "LOGIN" | "VEHICLE" | "APP" | "OTHER";

export interface SupportParticipant {
  userId: string;
  name: string;
  photoUrl?: string | null;
  joinedAt: string;
}

export interface SupportMessage {
  id: string;
  caseId: string;
  clientId?: string | null;
  senderType: SupportSenderType;
  senderUserId?: string | null;
  senderName?: string | null;
  kind: SupportMessageKind;
  body?: string | null;
  attachmentUrl?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  durationSeconds?: number | null;
  transcript?: string | null;
  createdAt: string;
  /** Phone-only state for a message still going up. */
  pending?: "sending" | "failed";
  localUrl?: string;
  progress?: number;
}

export interface SupportCaseView {
  id: string;
  caseNumber: string;
  status: "OPEN" | "CLOSED";
  createdAt: string;
  closedAt?: string | null;
  closedByName?: string | null;
  rating?: "HELPFUL" | "NOT_HELPFUL" | null;
  participants: SupportParticipant[];
}

export interface SupportConversation {
  currentCase: SupportCaseView | null;
  messages: SupportMessage[];
  hasMore: boolean;
  unreadCount: number;
  staffLastReadAt?: string | null;
}

export interface SupportEvent {
  type: "MESSAGE" | "MESSAGE_UPDATED" | "CASE" | "TYPING" | "READ" | "DRIVER_READ" | "AI_THINKING";
  caseId: string;
  driverCase?: SupportCaseView | null;
  message?: SupportMessage | null;
  name?: string | null;
  userId?: string | null;
  at: string;
}

export interface SendSupportMessage {
  clientId: string;
  kind?: SupportMessageKind;
  body?: string;
  attachmentUrl?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  durationSeconds?: number;
  topic?: SupportTopic;
}

/* ------------------------------------------------------------------ API */

const BASE = "/driver-app/support";
export const SUPPORT_CONVERSATION_QUERY_KEY = ["support-conversation"] as const;
export const SUPPORT_UNREAD_QUERY_KEY = ["support-unread"] as const;
export const supportQueueFor = (userId: string) => `/user/${userId}/queue/support`;

export const supportApi = {
  conversation: async (before?: string) =>
    (await apiFetchClient.get<ApiResponse<SupportConversation>>(
      `${BASE}/conversation${before ? `?before=${encodeURIComponent(before)}` : ""}`,
    )).data.data,
  unread: async () => (await apiFetchClient.get<ApiResponse<{ count: number }>>(`${BASE}/unread`)).data.data,
  send: async (body: SendSupportMessage) =>
    (await apiFetchClient.post<ApiResponse<SupportMessage>, SendSupportMessage>(`${BASE}/messages`, body)).data.data,
  read: async () => {
    await apiFetchClient.post(`${BASE}/read`, {});
  },
  typing: async () => {
    await apiFetchClient.post(`${BASE}/typing`, {});
  },
  /** A pilot-report problem (the photo and what the app said) sent to the support chat. */
  reportChecklistIssue: async (body: {
    clientId: string;
    checklistType: "PRE_TRIP" | "POST_TRIP";
    stepLabel: string;
    imageUrl?: string;
    appMessage?: string;
    note?: string;
  }) => (await apiFetchClient.post<ApiResponse<SupportMessage>, typeof body>(`${BASE}/report-checklist-issue`, body)).data.data,
  /** An app error (what failed, the message, the request id) sent to the support chat. */
  reportError: async (body: {
    clientId: string;
    requestId?: string;
    screen: string;
    message?: string;
    method?: string;
    apiPath?: string;
    httpStatus?: number;
    errorCode?: string;
    occurredAt: string;
    note?: string;
  }) => (await apiFetchClient.post<ApiResponse<SupportMessage>, typeof body>(`${BASE}/report-error`, body)).data.data,
  rate: async (caseId: string, rating: "HELPFUL" | "NOT_HELPFUL") =>
    (await apiFetchClient.post<ApiResponse<SupportCaseView>, { rating: string }>(`${BASE}/cases/${caseId}/rating`, { rating }))
      .data.data,
};

export const newClientId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/* ------------------------------------------------------------------ cache helpers */

export const upsertSupportMessage = (queryClient: QueryClient, message: SupportMessage) => {
  queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, (data) => {
    if (!data) return data;
    const index = data.messages.findIndex(
      (m) => m.id === message.id || (!!message.clientId && m.clientId === message.clientId),
    );
    if (index >= 0) {
      const messages = data.messages.slice();
      messages[index] = { ...data.messages[index], ...message, pending: undefined, localUrl: data.messages[index].localUrl };
      return { ...data, messages };
    }
    return { ...data, messages: [...data.messages, message] };
  });
};

export const patchSupportMessage = (queryClient: QueryClient, clientId: string, patch: Partial<SupportMessage>) => {
  queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, (data) =>
    data ? { ...data, messages: data.messages.map((m) => (m.clientId === clientId ? { ...m, ...patch } : m)) } : data,
  );
};

/* ------------------------------------------------------------------ "is support typing" store */

type TypingState = { name: string; until: number } | null;
let typingState: TypingState = null;
const typingListeners = new Set<() => void>();
const emitTyping = () => typingListeners.forEach((l) => l());

const setSupportTyping = (name: string | null) => {
  typingState = name ? { name, until: Date.now() + 5000 } : null;
  emitTyping();
  if (name) {
    setTimeout(() => {
      if (typingState && typingState.until <= Date.now()) {
        typingState = null;
        emitTyping();
      }
    }, 5200);
  }
};

export const useSupportTyping = () =>
  useSyncExternalStore(
    (l) => {
      typingListeners.add(l);
      return () => typingListeners.delete(l);
    },
    () => typingState,
    () => null,
  );

/* ------------------------------------------------------------------ socket events */

/** Is the chat screen in front of the driver right now (then new replies count as read). */
let chatOpen = false;
export const setSupportChatOpen = (open: boolean) => {
  chatOpen = open;
};
export const isSupportChatOpen = () => chatOpen && typeof document !== "undefined" && document.visibilityState === "visible";

/**
 * Applies a frame from /user/{id}/queue/support. Returns the staff message to announce (banner) when the
 * driver isn't looking at the chat, else null.
 */
export const applySupportEvent = (queryClient: QueryClient, event: SupportEvent): SupportMessage | null => {
  switch (event.type) {
    case "MESSAGE":
    case "MESSAGE_UPDATED": {
      const message = event.message;
      if (!message) return null;
      upsertSupportMessage(queryClient, message);
      if (message.senderType === "STAFF") setSupportTyping(null);
      if (event.type === "MESSAGE" && message.senderType === "STAFF") {
        if (isSupportChatOpen()) {
          void supportApi.read().catch(() => undefined);
          return null;
        }
        queryClient.setQueryData<{ count: number }>(SUPPORT_UNREAD_QUERY_KEY, (d) => ({ count: (d?.count ?? 0) + 1 }));
        return message;
      }
      if (event.type === "MESSAGE" && message.senderType === "SYSTEM") {
        void queryClient.invalidateQueries({ queryKey: SUPPORT_UNREAD_QUERY_KEY });
      }
      return null;
    }
    case "CASE":
      if (event.driverCase) {
        queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, (d) =>
          d ? { ...d, currentCase: event.driverCase! } : d,
        );
      }
      return null;
    case "TYPING":
      if (event.name) setSupportTyping(event.name);
      return null;
    case "READ":
      queryClient.setQueryData<SupportConversation>(SUPPORT_CONVERSATION_QUERY_KEY, (d) =>
        d ? { ...d, staffLastReadAt: event.at } : d,
      );
      return null;
    default:
      return null;
  }
};

/* ------------------------------------------------------------------ hooks */

export const useSupportConversation = () => {
  const live = useIsNotificationSocketLive();
  return useQuery({
    queryKey: SUPPORT_CONVERSATION_QUERY_KEY,
    queryFn: () => supportApi.conversation(),
    staleTime: 30_000,
    // The socket delivers messages; poll only while it is down.
    refetchInterval: live ? false : 15_000,
    meta: { persist: false },
  });
};

export const useSupportUnread = () => {
  const live = useIsNotificationSocketLive();
  return useQuery({
    queryKey: SUPPORT_UNREAD_QUERY_KEY,
    queryFn: supportApi.unread,
    staleTime: 30_000,
    refetchInterval: live ? false : 60_000,
    select: (d) => d?.count ?? 0,
  });
};

/** Marks the chat read while it's on screen, and when the driver comes back to it. */
export const useMarkSupportRead = (enabled: boolean, lastStaffMessageId?: string) => {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    setSupportChatOpen(true);
    const read = () => {
      if (document.visibilityState !== "visible") return;
      queryClient.setQueryData<{ count: number }>(SUPPORT_UNREAD_QUERY_KEY, { count: 0 });
      void supportApi.read().catch(() => undefined);
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      setSupportChatOpen(false);
      document.removeEventListener("visibilitychange", read);
    };
  }, [enabled, lastStaffMessageId, queryClient]);
};
