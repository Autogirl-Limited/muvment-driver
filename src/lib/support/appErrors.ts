"use client";

import { useSyncExternalStore } from "react";

/**
 * Failed requests the driver may want to send to support. The API client and the photo uploader record each
 * failure here (what was called, the status, the message and the server's request id). An error banner can then
 * offer "Send this to support", and the Help chat can offer "Send the error you just got".
 */
export type AppErrorRecord = {
  key: string;
  /** Epoch ms. */
  at: number;
  method?: string;
  apiPath?: string;
  status?: number;
  code?: string;
  /** What the server or app said. */
  message?: string;
  /** The server's request id (from the error body or the X-Request-Id header); none when it never reached us. */
  requestId?: string;
  /** The screen the driver was on (pathname). */
  screen: string;
  reported?: boolean;
};

const MAX = 10;
let records: AppErrorRecord[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Calls that shouldn't be offered: support itself (no loops), sign-in, and background noise. */
const IGNORED = [/^\/driver-app\/support\b/, /^\/auth\//, /^\/notification\b/, /^\/driver-app\/devices\b/];

export const recordAppError = (error: Omit<AppErrorRecord, "key" | "at" | "screen">) => {
  if (typeof window === "undefined") return;
  if (error.apiPath && IGNORED.some((re) => re.test(error.apiPath!))) return;
  if (error.status === 401) return;
  const record: AppErrorRecord = {
    ...error,
    requestId: error.requestId?.trim().toUpperCase() || undefined,
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
    screen: window.location.pathname,
  };
  records = [record, ...records].slice(0, MAX);
  emit();
};

/** The newest error not yet sent, if it happened within maxAgeMs. */
export const latestReportable = (maxAgeMs: number): AppErrorRecord | undefined =>
  records.find((r) => !r.reported && Date.now() - r.at <= maxAgeMs);

export const markReported = (key: string) => {
  records = records.map((r) => (r.key === key ? { ...r, reported: true } : r));
  emit();
};

const EMPTY: AppErrorRecord[] = [];

/** All recent failures (newest first); re-renders when one is recorded or sent. */
export const useAppErrors = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => records,
    () => EMPTY,
  );

/* ------------------------------------------------------------------ open the report sheet from anywhere */

const OPEN_EVENT = "muvment:report-app-error";

/** Opens the "Send this to support" sheet (mounted once in AppShell). shownMessage = what the driver saw. */
export const requestErrorReport = (record: AppErrorRecord, shownMessage?: string) => {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { record, shownMessage } }));
};

export const onErrorReportRequested = (handler: (record: AppErrorRecord, shownMessage?: string) => void) => {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<{ record: AppErrorRecord; shownMessage?: string }>).detail;
    if (detail?.record) handler(detail.record, detail.shownMessage);
  };
  window.addEventListener(OPEN_EVENT, listener);
  return () => window.removeEventListener(OPEN_EVENT, listener);
};

/** What the driver was doing, in plain words, from the screen they were on. */
export const screenLabel = (pathname: string): string => {
  const steps: Record<string, string> = {
    step1: "Vehicle",
    step2: "Exterior photos",
    step3: "Interior & dashboard",
    step4: "Health check & selfie",
    step5: "Health check & selfie",
    step6: "Health check & selfie",
  };
  const pre = pathname.match(/^\/checklist\/(step\d)/);
  if (pre) return `Pre-Ride report · ${steps[pre[1]] ?? pre[1]}`;
  const post = pathname.match(/^\/post-ride-checklist\/(step\d)/);
  if (post) return `Post-Ride report · ${post[1] === "step4" ? "Review & submit" : steps[post[1]] ?? post[1]}`;
  const table: [RegExp, string][] = [
    [/^\/checklist\/invoice/, "Starting a trip with an invoice"],
    [/^\/checklist/, "Pre-Ride report"],
    [/^\/post-ride-checklist/, "Post-Ride report"],
    [/^\/trip-navigation\//, "Trip navigation"],
    [/^\/trip\//, "A trip"],
    [/^\/trips/, "Trips"],
    [/^\/payments\/new/, "New payment request"],
    [/^\/payments/, "Payments"],
    [/^\/payment-account/, "Payment account"],
    [/^\/maintenance\/new/, "Car repair request"],
    [/^\/maintenance/, "Car maintenance"],
    [/^\/incident-report/, "Incident report"],
    [/^\/checklist-history|^\/checklist-report/, "Pilot report history"],
    [/^\/profile-photo/, "Profile photo"],
    [/^\/change-password/, "Changing password"],
    [/^\/my-schedule/, "My schedule"],
    [/^\/settings/, "Settings"],
    [/^\/home/, "Home"],
  ];
  return table.find(([re]) => re.test(pathname))?.[1] ?? pathname;
};
