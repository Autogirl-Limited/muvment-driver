import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetchClient } from "../client";
import type { Handover, HandoverCode, HandoverSummary, VerificationMethod } from "../handoverTypes";
import type { ApiResponse, PaginatedApiResponseData } from "../types";
import { useDriverNotificationSettings } from "./useDriverSettings";
import { useCurrentUser } from "./useUsers";
import { getHandoverSide, isHandoverActive } from "@/lib/handover/handover";

export const HANDOVERS_PATH = "/driver-app/handovers";
export const HANDOVER_LIST_QUERY_KEY = ["driver-handovers"] as const;
export const HANDOVER_QUERY_KEY = ["driver-handover"] as const;

const handoverPath = (id: string, action?: string) =>
  `${HANDOVERS_PATH}/${encodeURIComponent(id)}${action ? `/${action}` : ""}`;

/** Newest first. */
export const useHandovers = () =>
  useQuery<HandoverSummary[], Error>({
    queryKey: HANDOVER_LIST_QUERY_KEY,
    queryFn: async () => {
      const response = await apiFetchClient.get<ApiResponse<PaginatedApiResponseData<HandoverSummary>>>(
        `${HANDOVERS_PATH}?page=0&size=50`,
      );
      return [...(response.data.data.content ?? [])].sort((a, b) =>
        (b.initiatedAt ?? "").localeCompare(a.initiatedAt ?? ""),
      );
    },
    staleTime: 15_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

/** Polls while the handover is open, so each driver sees the other's progress. */
export const useHandover = (id?: string) =>
  useQuery<Handover, Error>({
    queryKey: [...HANDOVER_QUERY_KEY, id],
    queryFn: async () => {
      const response = await apiFetchClient.get<ApiResponse<Handover>>(handoverPath(id ?? ""));
      return response.data.data;
    },
    enabled: Boolean(id),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data && isHandoverActive(query.state.data.status) ? 5_000 : false),
    refetchOnWindowFocus: true,
  });

/**
 * Which side the signed-in driver is on. The API doesn't say whether participant
 * ids are driver ids or user ids, so both are matched.
 */
export const useMyHandoverSide = () => {
  const userId = useCurrentUser().data?.data.userId;
  const driverId = useDriverNotificationSettings().data?.data.driverId;

  return (handover?: HandoverSummary) => getHandoverSide(handover, [driverId, userId]);
};

export const useHandoverActions = (id: string) => {
  const queryClient = useQueryClient();
  // Server state is the truth: re-read after every step, successful or not.
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [...HANDOVER_QUERY_KEY, id] });
    void queryClient.invalidateQueries({ queryKey: HANDOVER_LIST_QUERY_KEY });
  };
  const post = async <TData, TBody = unknown>(action: string, body?: TBody, headers?: Record<string, string>) => {
    const response = await apiFetchClient.post<ApiResponse<TData>, TBody>(handoverPath(id, action), body, headers);
    return response.data.data;
  };

  return {
    start: useMutation({ mutationFn: () => post<Handover>("start"), onSettled: refresh }),
    confirmTrip: useMutation({ mutationFn: () => post<Handover>("confirm-trip"), onSettled: refresh }),
    verifyIncoming: useMutation({
      mutationFn: (body: { method: VerificationMethod; photoUrl?: string }) => post<Handover>("verify-incoming", body),
      onSettled: refresh,
    }),
    generateCode: useMutation({
      mutationFn: ({ regenerate }: { regenerate: boolean }) =>
        post<HandoverCode>(regenerate ? "code/regenerate" : "code"),
      onSettled: refresh,
    }),
    accept: useMutation({
      mutationFn: ({ code, idempotencyKey }: { code: string; idempotencyKey: string }) =>
        post<Handover>("accept", { code }, { "Idempotency-Key": idempotencyKey }),
      onSettled: () => {
        refresh();
        void queryClient.invalidateQueries({ queryKey: ["driver-trips"] });
        void queryClient.invalidateQueries({ queryKey: ["driver-trip"] });
      },
    }),
    cancel: useMutation({ mutationFn: (reason: string) => post<Handover>("cancel", { reason }), onSettled: refresh }),
  };
};
