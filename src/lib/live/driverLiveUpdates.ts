/**
 * Live data for the driver app. The server says over the WebSocket which of the driver's data changed
 * (`/user/{userId}/queue/live` for this driver, `/topic/driver-live` for a change that may touch any
 * driver), never the data itself; we refetch the matching queries so Home, Trips, Payments and the
 * pilot reports show it at once, without signing out and in again.
 */
import type { QueryClient, QueryKey } from "@tanstack/react-query";

import { DRIVER_PAYMENTS_QUERY_KEY } from "@/lib/api/hooks/useDriverPayments";
import { HANDOVER_LIST_QUERY_KEY, HANDOVER_QUERY_KEY } from "@/lib/api/hooks/useHandovers";
import { CHECKLIST_AI_QUERY_KEY } from "@/lib/api/hooks/useChecklistAi";
import {
  CHECKLIST_TRACKERS_QUERY_KEY,
  POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY,
  PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY,
  REPORT_VEHICLES_QUERY_KEY,
  SUBMITTED_CHECKLIST_PHOTOS_QUERY_KEY,
  TODAY_CHECKLIST_QUERY_KEY,
} from "@/lib/api/hooks/usePreRideChecklist";
import { DRIVER_SCHEDULE_QUERY_KEY } from "@/lib/api/hooks/useRideTimer";
import { CURRENT_USER_QUERY_KEY } from "@/lib/api/hooks/useUsers";

export type DriverLiveTopic = "TRIPS" | "PILOT_REPORTS" | "PAYMENTS" | "SCHEDULE" | "PROFILE";

const ALL_TOPICS: DriverLiveTopic[] = ["TRIPS", "PILOT_REPORTS", "PAYMENTS", "SCHEDULE", "PROFILE"];

export interface DriverLiveMessage {
  type: "DRIVER_DATA_CHANGED";
  topics: DriverLiveTopic[];
  tripIds?: string[];
  at?: string;
}

export const driverLiveQueueFor = (userId: string) => `/user/${userId}/queue/live`;
export const DRIVER_LIVE_TOPIC = "/topic/driver-live";

/** The queries each kind of change refreshes. */
const KEYS: Record<DriverLiveTopic, QueryKey[]> = {
  // Today's trips decide which pilot reports are owed, so Home's reports refresh with them.
  TRIPS: [
    ["driver-trips"],
    ["driver-trip-statistics"],
    TODAY_CHECKLIST_QUERY_KEY,
    REPORT_VEHICLES_QUERY_KEY,
    HANDOVER_LIST_QUERY_KEY,
    HANDOVER_QUERY_KEY,
  ],
  PILOT_REPORTS: [
    TODAY_CHECKLIST_QUERY_KEY,
    CHECKLIST_TRACKERS_QUERY_KEY,
    PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY,
    POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY,
    SUBMITTED_CHECKLIST_PHOTOS_QUERY_KEY,
    CHECKLIST_AI_QUERY_KEY,
  ],
  PAYMENTS: [DRIVER_PAYMENTS_QUERY_KEY, ["driver-trip-statistics"]],
  SCHEDULE: [DRIVER_SCHEDULE_QUERY_KEY],
  PROFILE: [CURRENT_USER_QUERY_KEY, REPORT_VEHICLES_QUERY_KEY],
};

const isTopic = (value: unknown): value is DriverLiveTopic =>
  typeof value === "string" && (ALL_TOPICS as string[]).includes(value);

/** Reads a socket frame; anything that isn't a live update gives undefined. */
export const parseDriverLiveMessage = (body: string): DriverLiveMessage | undefined => {
  try {
    const data = JSON.parse(body) as Record<string, unknown>;
    if (data?.type !== "DRIVER_DATA_CHANGED" || !Array.isArray(data.topics)) return undefined;
    return {
      type: "DRIVER_DATA_CHANGED",
      topics: data.topics.filter(isTopic),
      tripIds: Array.isArray(data.tripIds) ? data.tripIds.filter((id): id is string => typeof id === "string") : [],
      at: typeof data.at === "string" ? data.at : undefined,
    };
  } catch {
    return undefined;
  }
};

/**
 * Gathers updates that arrive close together (one save can touch a trip, its booking and a payment)
 * and refreshes each query once.
 */
export const createDriverLiveRefresher = (queryClient: QueryClient, delayMs = 400) => {
  let topics = new Set<DriverLiveTopic>();
  let tripIds = new Set<string>();
  let allTrips = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timer = undefined;
    const keys = new Map<string, QueryKey>();
    topics.forEach((topic) => KEYS[topic].forEach((key) => keys.set(JSON.stringify(key), key)));
    if (topics.has("TRIPS") || topics.has("PAYMENTS")) {
      if (allTrips || tripIds.size === 0) keys.set('["driver-trip"]', ["driver-trip"]);
      else tripIds.forEach((id) => keys.set(JSON.stringify(["driver-trip", id]), ["driver-trip", id]));
    }
    topics = new Set();
    tripIds = new Set();
    allTrips = false;
    keys.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));
  };

  const schedule = () => {
    if (!timer) timer = setTimeout(flush, delayMs);
  };

  return {
    /** A live update from the server. */
    apply(message: DriverLiveMessage) {
      if (!message.topics.length) return;
      message.topics.forEach((t) => topics.add(t));
      if (message.tripIds?.length) message.tripIds.forEach((id) => tripIds.add(id));
      else allTrips = true;
      schedule();
    },
    /** Refresh everything: after the socket reconnects, updates sent while it was down were missed. */
    refreshAll() {
      ALL_TOPICS.forEach((t) => topics.add(t));
      allTrips = true;
      schedule();
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
};
