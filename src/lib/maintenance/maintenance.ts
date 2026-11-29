"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetchClient } from "@/lib/api/client";
import type { ApiResponse } from "@/lib/api/types";

export type MaintenanceCategory =
  | "ENGINE"
  | "TYRES"
  | "BRAKES"
  | "BATTERY"
  | "AIR_CONDITIONING"
  | "WARNING_LIGHT"
  | "OIL_SERVICE"
  | "LIGHTS_ELECTRICAL"
  | "BODY_DAMAGE"
  | "OTHER";
export type MaintenanceUrgency = "CANNOT_DRIVE" | "SOON" | "CAN_WAIT";
export type MaintenanceStatus =
  | "SUBMITTED"
  | "ACKNOWLEDGED"
  | "SCHEDULED"
  | "AWAITING_PARTS"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "DECLINED"
  | "CANCELLED";

export interface MaintenanceAttachment {
  id: string;
  kind: "IMAGE" | "VIDEO" | "AUDIO";
  url: string;
  mime?: string | null;
  durationSeconds?: number | null;
}

export interface MaintenanceRequest {
  id: string;
  requestNumber: string;
  driverName: string;
  driverPhone?: string | null;
  plateNumber?: string | null;
  vehicleModel?: string | null;
  category: MaintenanceCategory;
  categoryLabel: string;
  urgency: MaintenanceUrgency;
  urgencyLabel: string;
  description?: string | null;
  odometerKm?: number | null;
  status: MaintenanceStatus;
  statusLabel: string;
  noteToDriver?: string | null;
  scheduledFor?: string | null;
  garageName?: string | null;
  createdAt: string;
  updatedAt: string;
  attachments: MaintenanceAttachment[];
}

export interface MaintenanceEvent {
  id: string;
  status?: MaintenanceStatus | null;
  statusLabel?: string | null;
  note?: string | null;
  actorType: "DRIVER" | "STAFF" | "SYSTEM";
  actorName?: string | null;
  createdAt: string;
}

export interface MaintenanceContext {
  driverName: string;
  driverPhone?: string | null;
  vehicle: { id: string; identifier?: string | null; plateNumber?: string | null; model?: string | null } | null;
  openRequests: number;
}

export interface CreateMaintenance {
  clientId: string;
  category: MaintenanceCategory;
  urgency: MaintenanceUrgency;
  description?: string;
  odometerKm?: number;
  plateNumber?: string;
  attachments: { url: string; mime: string; sizeBytes: number; durationSeconds?: number }[];
}

const BASE = "/driver-app/maintenance";
export const MAINTENANCE_QUERY_KEY = ["maintenance"] as const;

export const useMaintenanceContext = () =>
  useQuery({
    queryKey: [...MAINTENANCE_QUERY_KEY, "context"],
    queryFn: async () => (await apiFetchClient.get<ApiResponse<MaintenanceContext>>(`${BASE}/context`)).data.data,
    staleTime: 60_000,
  });

export const useMyMaintenanceRequests = () =>
  useQuery({
    queryKey: [...MAINTENANCE_QUERY_KEY, "list"],
    queryFn: async () => (await apiFetchClient.get<ApiResponse<MaintenanceRequest[]>>(`${BASE}/requests`)).data.data,
    staleTime: 30_000,
  });

export const useMaintenanceRequest = (id: string) =>
  useQuery({
    queryKey: [...MAINTENANCE_QUERY_KEY, "detail", id],
    queryFn: async () =>
      (await apiFetchClient.get<ApiResponse<{ request: MaintenanceRequest; events: MaintenanceEvent[] }>>(`${BASE}/requests/${id}`)).data.data,
    staleTime: 15_000,
  });

export const useCreateMaintenance = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateMaintenance) =>
      (await apiFetchClient.post<ApiResponse<MaintenanceRequest>, CreateMaintenance>(`${BASE}/requests`, body)).data.data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: MAINTENANCE_QUERY_KEY }),
  });
};

export const useCancelMaintenance = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await apiFetchClient.post<ApiResponse<MaintenanceRequest>, { reason?: string }>(`${BASE}/requests/${id}/cancel`, {})).data.data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: MAINTENANCE_QUERY_KEY }),
  });
};

/** Driver-friendly words and colours for each status. */
export const STATUS_UI: Record<MaintenanceStatus, { label: string; tone: "accent" | "warning" | "success" | "danger" | "muted"; step: number }> = {
  SUBMITTED: { label: "Sent", tone: "accent", step: 0 },
  ACKNOWLEDGED: { label: "Seen by the team", tone: "accent", step: 1 },
  SCHEDULED: { label: "Repair booked", tone: "accent", step: 2 },
  AWAITING_PARTS: { label: "Waiting for parts", tone: "warning", step: 2 },
  IN_PROGRESS: { label: "Being fixed", tone: "warning", step: 3 },
  COMPLETED: { label: "Fixed ✓", tone: "success", step: 4 },
  DECLINED: { label: "Not approved", tone: "danger", step: 4 },
  CANCELLED: { label: "Cancelled", tone: "muted", step: 4 },
};

export const isOpen = (s: MaintenanceStatus) => !["COMPLETED", "DECLINED", "CANCELLED"].includes(s);
