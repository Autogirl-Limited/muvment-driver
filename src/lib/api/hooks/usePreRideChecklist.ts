import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { ApiRequestError, apiFetchClient } from "../client";
import { syncTrackingWithStatus } from "../../tracking/useTripTracker";
import type {
  ApiErrorResponse,
  ApiResponse,
  ChecklistInvoiceVehicle,
  OutstandingPilotReportsResponse,
  ChecklistInvoiceVehicleData,
  ChecklistInvoiceVehiclesResponse,
  ChecklistTrackersResponse,
  ChecklistType,
  ChecklistStepResponse,
  DriverTripDetailsResponse,
  DriverTripStatus,
  PreRideChecklistSummary,
  ReportVehicleOption,
  ReportVehicles,
  SubmittedChecklistPhotos,
  SubmittedChecklistPhotosResponse,
  PostRideChecklistAggregateResponse,
  PreRideChecklistSummaryResponse,
  SubmitDriverPhotoChecklistPayload,
  SubmitExteriorChecklistPayload,
  SubmitInteriorChecklistPayload,
  SubmitChecklistResponse,
  SubmitVehicleHealthChecklistPayload,
  TodayChecklistResponse,
  TransitionDriverTripStatusResponse,
  UpdateInteriorMetadataPayload,
  VehicleFeatureCategory,
  VehicleFeaturesResponse,
} from "../types";

export const DRIVER_APP_CHECKLISTS_PATH = "/driver-app/checklists";
export const VEHICLE_FEATURES_PATH = "/public/vehicle-features";
export const ASSIGNED_VEHICLE_PATH = "/driver-app/settings/vehicle";
export const REPORT_VEHICLES_QUERY_KEY = ["report-vehicles"] as const;

export const PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY = [
  "pre-ride-checklist-summary",
] as const;

export const POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY = [
  "post-ride-checklist-aggregate",
] as const;

export const CHECKLIST_TRACKERS_QUERY_KEY = [
  "checklist-trackers",
] as const;

export const TODAY_CHECKLIST_QUERY_KEY = ["today-checklist"] as const;

const CHECKLIST_INVOICE_VEHICLES_PATH = `${DRIVER_APP_CHECKLISTS_PATH}/invoice`;

const buildChecklistPath = (trackerId: string, step: string) =>
  `${DRIVER_APP_CHECKLISTS_PATH}/${encodeURIComponent(trackerId)}/${step}`;

const buildChecklistTrackersPath = ({
  from,
  page = 0,
  size = 1,
  to,
}: {
  from: string;
  page?: number;
  size?: number;
  to: string;
}) => {
  const params = new URLSearchParams();

  params.set("from", from);
  params.set("to", to);
  params.set("page", String(page));
  params.set("size", String(size));

  return `${DRIVER_APP_CHECKLISTS_PATH}/tracker?${params.toString()}`;
};

const VEHICLE_FEATURES_QUERY_KEY = ["vehicle-features"] as const;

const buildChecklistStepSubmitPath = (step: string) =>
  `${DRIVER_APP_CHECKLISTS_PATH}/${step}`;

const buildChecklistTrackerPath = (trackerId: string, step: string) =>
  `${DRIVER_APP_CHECKLISTS_PATH}/${encodeURIComponent(trackerId)}/${step}`;

export const toChecklistInvoiceVehicle = (
  value: ChecklistInvoiceVehicleData | null | undefined,
  source: ChecklistInvoiceVehicle["source"],
): ChecklistInvoiceVehicle | undefined => {
  if (!value) return undefined;

  const id = value?.id?.trim();
  const name = value?.vehicleIdentifier?.trim();
  const identifier = value?.licensePlateNumber?.trim();

  if (!id || !name || !identifier) return undefined;

  const primaryImage = value.images?.find((image) => image.primary)?.url?.trim();
  const fallbackImage = value.images?.find((image) => image.url?.trim())?.url?.trim();

  return {
    id,
    imageUrl: primaryImage || fallbackImage,
    identifier,
    name,
    source,
  };
};

const normalizeChecklistInvoiceVehicles = (
  data: ChecklistInvoiceVehiclesResponse["data"],
): ChecklistInvoiceVehicle[] => {
  const candidates: Array<ChecklistInvoiceVehicle | undefined> = [
    toChecklistInvoiceVehicle(data.driverAssignedVehicle, "ASSIGNED"),
    toChecklistInvoiceVehicle(data.invoiceBookedVehicle, "INVOICE"),
  ];

  const vehicles = candidates.filter(
    (vehicle): vehicle is ChecklistInvoiceVehicle => Boolean(vehicle),
  );

  return [...new Map(vehicles.map((vehicle) => [vehicle.id, vehicle])).values()];
};

const buildTransitionPath = (
  tripId: string,
  driverTripStatus: DriverTripStatus,
) => {
  const params = new URLSearchParams();

  params.set("driverTripStatus", driverTripStatus);

  return `${buildChecklistPath(tripId, "transition")}?${params.toString()}`;
};

const logChecklistSubmit = ({
  checklistType,
  photoCount,
  step,
  trackerId,
}: {
  checklistType?: string;
  photoCount?: number;
  step: string;
  trackerId: string;
}) => {
  if (process.env.NODE_ENV !== "development") {
    return;
  }

  console.log("[checklist:submit]", {
    checklistType,
    photoCount,
    step,
    trackerId,
  });
};

const createIdempotencyKey = (step: string, trackerId: string) =>
  `${step}-${trackerId}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;

const withOptionalChecklistTrackerId = <
  TPayload extends { checklistTrackerId?: string },
>(
  payload: TPayload,
  trackerId?: string,
) => {
  const trimmedTrackerId = trackerId?.trim();

  return {
    ...payload,
    ...(payload.checklistTrackerId || !trimmedTrackerId
      ? {}
      : { checklistTrackerId: trimmedTrackerId }),
  };
};

const getPreRideChecklistSummaryQueryKey = (trackerId?: string) => [
  ...PRE_RIDE_CHECKLIST_SUMMARY_QUERY_KEY,
  trackerId,
];

const getPostRideChecklistAggregateQueryKey = (trackerId?: string) => [
  ...POST_RIDE_CHECKLIST_AGGREGATE_QUERY_KEY,
  trackerId,
];

const createEmptyPreRideChecklistSummaryResponse = (): PreRideChecklistSummaryResponse => ({
  data: {
    driverPhoto: {
      photosCaptured: 0,
      valid: false,
    },
    exteriorPhotos: {
      photosCaptured: 0,
      valid: false,
    },
    interiorPhotos: {
      photosCaptured: 0,
      valid: false,
    },
    totalCompletionTime: "Unavailable",
    vehicleHealthCheckPhotos: {
      photosCaptured: 0,
      valid: false,
    },
    vehicleInfo: {
      vehicleIdentifier: "",
      vehicleName: "",
    },
  },
  message: "No checklist progress found for this tracker.",
  status: "SUCCESSFUL",
  timestamp: new Date().toISOString(),
});

const isPreRideChecklistSummaryResponse = (
  response: unknown,
): response is PreRideChecklistSummaryResponse => {
  const data = (response as { data?: Partial<PreRideChecklistSummary> }).data;

  return Boolean(
    data?.driverPhoto &&
      data.exteriorPhotos &&
      data.interiorPhotos &&
      data.vehicleHealthCheckPhotos,
  );
};

const invalidateChecklistQueries = (
  queryClient: ReturnType<typeof useQueryClient>,
  trackerId: string,
) => {
  void queryClient.invalidateQueries({
    queryKey: getPreRideChecklistSummaryQueryKey(trackerId),
  });
  void queryClient.invalidateQueries({
    queryKey: getPostRideChecklistAggregateQueryKey(trackerId),
  });
  void queryClient.invalidateQueries({
    queryKey: CHECKLIST_TRACKERS_QUERY_KEY,
  });
  void queryClient.invalidateQueries({
    queryKey: TODAY_CHECKLIST_QUERY_KEY,
  });
  void queryClient.invalidateQueries({
    queryKey: ["submitted-checklist-photos", trackerId],
  });
  // A handover report changes what the handover allows next.
  void queryClient.invalidateQueries({ queryKey: ["driver-handover"] });
};

const withChecklistTimestamps = <
  TPayload extends { capturedAt?: string; completedAt?: string },
>(
  payload: TPayload,
) => {
  const timestamp = new Date().toISOString();

  return {
    ...payload,
    capturedAt: payload.capturedAt ?? timestamp,
    completedAt: payload.completedAt ?? timestamp,
  };
};

export const usePreRideChecklistSummary = (
  trackerId?: string,
  options: { enabled?: boolean } = {},
) =>
  useQuery<PreRideChecklistSummaryResponse, Error>({
    queryKey: getPreRideChecklistSummaryQueryKey(trackerId),
    queryFn: async () => {
      if (!trackerId) {
        throw new Error("Missing checklist tracker ID.");
      }

      const response = await apiFetchClient.request<
        PreRideChecklistSummaryResponse | ApiErrorResponse
      >(buildChecklistPath(trackerId, "summary"), {
        acceptedStatuses: [404],
        method: "GET",
        silent: true,
      });

      if (isPreRideChecklistSummaryResponse(response)) {
        return response;
      }

      return createEmptyPreRideChecklistSummaryResponse();
    },
    enabled: Boolean(trackerId) && (options.enabled ?? true),
    retry: false,
    staleTime: 15_000,
  });

export const usePostRideChecklistAggregate = (
  trackerId?: string,
  options: { enabled?: boolean } = {},
) =>
  useQuery<PostRideChecklistAggregateResponse, Error>({
    queryKey: getPostRideChecklistAggregateQueryKey(trackerId),
    queryFn: async () => {
      if (!trackerId) {
        throw new Error("Missing checklist tracker ID.");
      }

      const response =
        await apiFetchClient.get<PostRideChecklistAggregateResponse>(
          buildChecklistPath(trackerId, "aggregate"),
        );

      return response.data;
    },
    enabled: Boolean(trackerId) && (options.enabled ?? true),
    staleTime: 15_000,
  });

/**
 * Under the today-checklist key, so everything that refreshes today's checklist
 * (report submits, ride start/end) refreshes this too.
 */
export const OUTSTANDING_PILOT_REPORTS_QUERY_KEY = [...TODAY_CHECKLIST_QUERY_KEY, "outstanding"] as const;

/** Pilot reports the driver still owes, and whether they block new work. */
export const useOutstandingPilotReports = (options: { enabled?: boolean } = {}) =>
  useQuery<OutstandingPilotReportsResponse, Error>({
    queryKey: OUTSTANDING_PILOT_REPORTS_QUERY_KEY,
    queryFn: async () => {
      const response = await apiFetchClient.get<OutstandingPilotReportsResponse>(
        `${DRIVER_APP_CHECKLISTS_PATH}/outstanding`,
      );

      return response.data;
    },
    enabled: options.enabled ?? true,
    staleTime: 15_000,
    // A trip ending (or midnight) can make a report due without any action here.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

export const useTodayChecklist = () =>
  useQuery<TodayChecklistResponse, Error>({
    queryKey: TODAY_CHECKLIST_QUERY_KEY,
    queryFn: async () => {
      const response = await apiFetchClient.get<TodayChecklistResponse>(
        `${DRIVER_APP_CHECKLISTS_PATH}/today`,
      );

      return response.data;
    },
    staleTime: 15_000,
  });

export const useLookupChecklistInvoiceVehicles = () =>
  useMutation<ChecklistInvoiceVehicle[], Error, string>({
    mutationFn: async (invoiceNumber) => {
      const normalizedInvoiceNumber = invoiceNumber.trim();
      if (!normalizedInvoiceNumber) throw new Error("Enter a booking invoice number.");

      const response = await apiFetchClient.get<ChecklistInvoiceVehiclesResponse>(
        `${CHECKLIST_INVOICE_VEHICLES_PATH}/${encodeURIComponent(normalizedInvoiceNumber)}/vehicles`,
      );
      const vehicles = normalizeChecklistInvoiceVehicles(response.data.data);

      if (vehicles.length === 0) {
        throw new Error("No usable vehicle was returned for this invoice number.");
      }

      return vehicles;
    },
  });

export const useChecklistTrackers = ({
  enabled = true,
  from,
  page = 0,
  size = 1,
  to,
}: {
  enabled?: boolean;
  from?: string;
  page?: number;
  size?: number;
  to?: string;
}) =>
  useQuery<ChecklistTrackersResponse, Error>({
    queryKey: [...CHECKLIST_TRACKERS_QUERY_KEY, { from, page, size, to }],
    queryFn: async () => {
      if (!from || !to) {
        throw new Error("Missing checklist tracker date range.");
      }

      const response = await apiFetchClient.get<ChecklistTrackersResponse>(
        buildChecklistTrackersPath({
          from,
          page,
          size,
          to,
        }),
      );

      return response.data;
    },
    enabled: Boolean(from && to) && enabled,
    staleTime: 30_000,
  });

export const useInfiniteChecklistTrackers = ({
  enabled = true,
  from,
  size = 50,
  to,
}: {
  enabled?: boolean;
  from?: string;
  size?: number;
  to?: string;
}) =>
  useInfiniteQuery<ChecklistTrackersResponse, Error>({
    queryKey: [...CHECKLIST_TRACKERS_QUERY_KEY, "infinite", { from, size, to }],
    queryFn: async ({ pageParam }) => {
      if (!from || !to) {
        throw new Error("Missing checklist tracker date range.");
      }

      const response = await apiFetchClient.get<ChecklistTrackersResponse>(
        buildChecklistTrackersPath({
          from,
          page: Number(pageParam),
          size,
          to,
        }),
      );

      return response.data;
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const { currentPage, totalPages } = lastPage.data;
      const nextPage = currentPage + 1;

      return nextPage < totalPages ? nextPage : undefined;
    },
    enabled: Boolean(from && to) && enabled,
    staleTime: 30_000,
  });

export const useVehicleFeatures = (
  vehicleId?: string | null,
  options: { category?: VehicleFeatureCategory; enabled?: boolean } = {},
) =>
  useQuery<VehicleFeaturesResponse, Error>({
    queryKey: [...VEHICLE_FEATURES_QUERY_KEY, vehicleId?.trim() || "all", options.category ?? "all-categories"],
    queryFn: async () => {
      const trimmedVehicleId = vehicleId?.trim();
      const basePath = trimmedVehicleId
        ? `${VEHICLE_FEATURES_PATH}/${encodeURIComponent(trimmedVehicleId)}`
        : VEHICLE_FEATURES_PATH;
      const params = new URLSearchParams();
      if (options.category) params.set("category", options.category);
      const path = params.size > 0 ? `${basePath}?${params.toString()}` : basePath;
      const response = await apiFetchClient.get<VehicleFeaturesResponse>(
        path,
      );

      return response.data;
    },
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
  });

export const useSubmitExteriorChecklist = () => {
  const queryClient = useQueryClient();

  return useMutation<
    ChecklistStepResponse,
    Error,
    {
      idempotencyKey?: string;
      idempotencyScopeId?: string;
      payload: SubmitExteriorChecklistPayload;
      trackerId?: string;
    }
  >({
    mutationFn: async ({
      idempotencyKey,
      idempotencyScopeId,
      payload,
      trackerId,
    }) => {
      const idempotencyId =
        trackerId?.trim() || idempotencyScopeId?.trim() || "new-checklist";

      logChecklistSubmit({
        checklistType: payload.checklistType,
        photoCount: payload.uploadPhotos.length,
        step: "exterior",
        trackerId: idempotencyId,
      });

      const response = await apiFetchClient.post<
        ChecklistStepResponse,
        SubmitExteriorChecklistPayload
      >(
        buildChecklistStepSubmitPath("exterior"),
        withChecklistTimestamps(withOptionalChecklistTrackerId(payload, trackerId)),
        {
          "Idempotency-Key":
            idempotencyKey ?? createIdempotencyKey("exterior", idempotencyId),
        },
      );

      return response.data;
    },
    onSuccess: (response, { trackerId }) => {
      const resolvedTrackerId =
        trackerId?.trim() || response.data.checklistTrackerId?.trim();

      if (resolvedTrackerId) {
        invalidateChecklistQueries(queryClient, resolvedTrackerId);
      } else {
        void queryClient.invalidateQueries({
          queryKey: TODAY_CHECKLIST_QUERY_KEY,
        });
      }
    },
  });
};

export const useSubmitInteriorChecklist = () => {
  const queryClient = useQueryClient();

  return useMutation<
    ChecklistStepResponse,
    Error,
    {
      idempotencyKey?: string;
      payload: SubmitInteriorChecklistPayload;
      trackerId: string;
    }
  >({
    mutationFn: async ({ idempotencyKey, payload, trackerId }) => {
      logChecklistSubmit({
        checklistType: payload.checklistType,
        photoCount: payload.uploadPhotos.length,
        step: "interior",
        trackerId,
      });

      const response = await apiFetchClient.post<
        ChecklistStepResponse,
        SubmitInteriorChecklistPayload
      >(
        // The dashboard is read in the background; the screen follows the
        // reading itself rather than waiting on this request.
        `${buildChecklistStepSubmitPath("interior")}?waitForReading=false`,
        withChecklistTimestamps({
          ...payload,
          checklistTrackerId: payload.checklistTrackerId ?? trackerId,
        }),
        {
          "Idempotency-Key":
            idempotencyKey ?? createIdempotencyKey("interior", trackerId),
        },
      );

      return response.data;
    },
    onSuccess: (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
    },
  });
};

export const useUpdateInteriorMetadata = () => {
  const queryClient = useQueryClient();

  return useMutation<
    ChecklistStepResponse,
    Error,
    { payload: UpdateInteriorMetadataPayload; trackerId: string }
  >({
    mutationFn: async ({ payload, trackerId }) => {
      logChecklistSubmit({
        checklistType: payload.checklistType,
        step: "interior-correction",
        trackerId,
      });

      const response = await apiFetchClient.patch<
        ChecklistStepResponse,
        UpdateInteriorMetadataPayload
      >(
        buildChecklistStepSubmitPath("interior"),
        payload,
        {
          "Idempotency-Key": createIdempotencyKey("interior-correction", trackerId),
        },
      );

      return response.data;
    },
    onSuccess: (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
    },
  });
};

export const useReanalyzeInteriorChecklist = () => {
  const queryClient = useQueryClient();

  return useMutation<
    ChecklistStepResponse,
    Error,
    { checklistType: ChecklistType; trackerId: string }
  >({
    mutationFn: async ({ checklistType, trackerId }) => {
      const response = await apiFetchClient.post<
        ChecklistStepResponse,
        { checklistType: ChecklistType }
      >(
        `${buildChecklistTrackerPath(trackerId, "analyze")}?waitForReading=false`,
        { checklistType },
      );

      return response.data;
    },
    onSuccess: (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
    },
  });
};

export const useSubmitVehicleHealthChecklist = () => {
  const queryClient = useQueryClient();

  return useMutation<
    ChecklistStepResponse,
    Error,
    {
      idempotencyKey?: string;
      payload: SubmitVehicleHealthChecklistPayload;
      trackerId: string;
    }
  >({
    mutationFn: async ({ idempotencyKey, payload, trackerId }) => {
      logChecklistSubmit({
        photoCount: payload.uploadPhotos.length,
        step: "vehicle-health-check",
        trackerId,
      });

      const response = await apiFetchClient.post<
        ChecklistStepResponse,
        SubmitVehicleHealthChecklistPayload
      >(
        buildChecklistStepSubmitPath("vehicle-health-check"),
        withChecklistTimestamps({
          ...payload,
          checklistTrackerId: payload.checklistTrackerId ?? trackerId,
        }),
        {
          "Idempotency-Key":
            idempotencyKey ??
            createIdempotencyKey("vehicle-health-check", trackerId),
        },
      );

      return response.data;
    },
    onSuccess: (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
    },
  });
};

export const useSubmitDriverPhotoChecklist = () => {
  const queryClient = useQueryClient();

  return useMutation<
    ChecklistStepResponse,
    Error,
    {
      idempotencyKey?: string;
      payload: SubmitDriverPhotoChecklistPayload;
      trackerId: string;
    }
  >({
    mutationFn: async ({ idempotencyKey, payload, trackerId }) => {
      logChecklistSubmit({
        photoCount: payload.uploadPhotos.length,
        step: "driver-photo",
        trackerId,
      });

      const response = await apiFetchClient.post<
        ChecklistStepResponse,
        SubmitDriverPhotoChecklistPayload
      >(
        buildChecklistStepSubmitPath("driver-photo"),
        withChecklistTimestamps({
          ...payload,
          checklistTrackerId: payload.checklistTrackerId ?? trackerId,
        }),
        {
          "Idempotency-Key":
            idempotencyKey ?? createIdempotencyKey("driver-photo", trackerId),
        },
      );

      return response.data;
    },
    onSuccess: (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
    },
  });
};

export const useSubmitChecklist = () => {
  const queryClient = useQueryClient();

  return useMutation<
    SubmitChecklistResponse,
    Error,
    { checklistType: ChecklistType; trackerId: string }
  >({
    mutationFn: async ({ checklistType, trackerId }) => {
      logChecklistSubmit({
        step: "submit",
        trackerId,
      });

      const response =
        await apiFetchClient.post<
          SubmitChecklistResponse,
          { checklistType: ChecklistType }
        >(
          buildChecklistTrackerPath(trackerId, "submit"),
          { checklistType },
        );

      return response.data;
    },
    onSuccess: (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
      void queryClient.invalidateQueries({
        queryKey: ["driver-trips"],
      });
    },
  });
};

export const useTransitionDriverTripStatus = () => {
  const queryClient = useQueryClient();

  return useMutation<
    TransitionDriverTripStatusResponse,
    Error,
    { driverTripStatus: DriverTripStatus; tripId: string }
  >({
    mutationFn: async ({ driverTripStatus, tripId }) => {
      const response =
        await apiFetchClient.put<TransitionDriverTripStatusResponse>(
          buildTransitionPath(tripId, driverTripStatus),
        );

      return response.data;
    },
    onSuccess: (response, { tripId }) => {
      queryClient.setQueryData<DriverTripDetailsResponse>(
        ["driver-trip", tripId],
        (currentTrip) => {
          if (!currentTrip?.data) {
            return currentTrip;
          }

          return {
            ...currentTrip,
            data: {
              ...currentTrip.data,
              driverTripStatus: response.data.driverTripStatus,
            },
          };
        },
      );
      // Start or stop sharing the driver's location with the passenger's live map.
      syncTrackingWithStatus(tripId, response.data.driverTripStatus);
      invalidateChecklistQueries(queryClient, tripId);
      void queryClient.invalidateQueries({
        queryKey: ["driver-trip", tripId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["driver-trips"],
      });
    },
  });
};

const fetchAssignedVehicle = async (): Promise<ReportVehicles> => {
  try {
    const response = await apiFetchClient.get<ApiResponse<ChecklistInvoiceVehicleData | null>>(ASSIGNED_VEHICLE_PATH);
    const vehicle = toChecklistInvoiceVehicle(response.data.data, "ASSIGNED");

    return {
      mustChoose: false,
      suggestedVehicleId: vehicle?.id,
      vehicles: vehicle
        ? [
            {
              source: "ASSIGNED",
              vehicleId: vehicle.id,
              vehicleIdentifier: vehicle.identifier,
              vehicleImageUrl: vehicle.imageUrl,
              vehicleName: vehicle.name,
            },
          ]
        : [],
    };
  } catch (error) {
    // "No vehicle assigned" may come back as a 404 rather than empty data.
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 204)) {
      return { mustChoose: false, vehicles: [] };
    }

    throw error;
  }
};

/**
 * The cars a Pre-Ride report can be about: the ones on the driver's trips that
 * day, then their assigned car. Always refetched, so a trip or car given a
 * moment ago shows up. `vehicles` is empty when the driver has no car.
 */
export const useReportVehicles = (trackerId?: string, options: { enabled?: boolean } = {}) =>
  useQuery<ReportVehicles, Error>({
    queryKey: [...REPORT_VEHICLES_QUERY_KEY, trackerId ?? "new"],
    queryFn: async () => {
      try {
        const response = await apiFetchClient.get<ApiResponse<ReportVehicles>>(
          `${DRIVER_APP_CHECKLISTS_PATH}/vehicles${trackerId ? `?checklistTrackerId=${encodeURIComponent(trackerId)}` : ""}`,
        );

        return response.data.data;
      } catch (error) {
        // A server without this endpoint yet: the assigned car, as before.
        if (error instanceof ApiRequestError && (error.status === 404 || error.status === 405)) {
          return fetchAssignedVehicle();
        }

        throw error;
      }
    },
    enabled: options.enabled ?? true,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

/** Autogirl cars whose plate has these numbers, for a driver whose car isn't listed. Empty text asks nothing. */
export const useFindReportVehicles = (plate: string) =>
  useQuery<ReportVehicleOption[], Error>({
    queryKey: [...REPORT_VEHICLES_QUERY_KEY, "search", plate],
    queryFn: async () => {
      try {
        const response = await apiFetchClient.get<ApiResponse<ReportVehicleOption[]>>(
          `${DRIVER_APP_CHECKLISTS_PATH}/vehicles/search?plate=${encodeURIComponent(plate)}`,
        );

        return response.data.data ?? [];
      } catch (error) {
        // A server without this endpoint yet finds nothing.
        if (error instanceof ApiRequestError && (error.status === 404 || error.status === 405)) return [];

        throw error;
      }
    },
    enabled: Boolean(plate),
    retry: 1,
    staleTime: 60_000,
  });

/** Confirms the car of a saved report, or moves the report to another of the driver's cars. */
export const useSetReportVehicle = () => {
  const queryClient = useQueryClient();

  return useMutation<void, Error, { checklistType: ChecklistType; trackerId: string; vehicleId: string }>({
    mutationFn: async ({ checklistType, trackerId, vehicleId }) => {
      await apiFetchClient.put(buildChecklistPath(trackerId, "vehicle"), { checklistType, vehicleId });
    },
    onSuccess: async (_response, { trackerId }) => {
      invalidateChecklistQueries(queryClient, trackerId);
      // The photos and mileage are compared again with the new car.
      void queryClient.invalidateQueries({ queryKey: ["checklist-ai"] });
      // Still "saving" until the screen knows the new car.
      await Promise.all([
        queryClient.refetchQueries({ queryKey: getPreRideChecklistSummaryQueryKey(trackerId), type: "active" }),
        queryClient.refetchQueries({ queryKey: getPostRideChecklistAggregateQueryKey(trackerId), type: "active" }),
      ]);
    },
  });
};

export const SUBMITTED_CHECKLIST_PHOTOS_QUERY_KEY = ["submitted-checklist-photos"] as const;

/**
 * The photos and readings the driver already submitted for this report, to
 * show a submitted step again when this phone has no copy of its own (another
 * phone, a reinstall). Resolves to null if the server can't say.
 */
export const useSubmittedChecklistPhotos = (
  trackerId?: string,
  options: { enabled?: boolean } = {},
) =>
  useQuery<SubmittedChecklistPhotos | null, Error>({
    queryKey: [...SUBMITTED_CHECKLIST_PHOTOS_QUERY_KEY, trackerId],
    queryFn: async () => {
      try {
        const response = await apiFetchClient.get<SubmittedChecklistPhotosResponse>(
          buildChecklistPath(trackerId ?? "", "photos"),
        );
        return response.data.data ?? null;
      } catch {
        // An older server without this endpoint: the summary is all there is.
        return null;
      }
    },
    enabled: Boolean(trackerId) && (options.enabled ?? true),
    staleTime: 60_000,
  });

/** The submitted photos of one step, by slot (FRONT, DASHBOARD...). */
export const submittedImagesFor = (
  submitted: SubmittedChecklistPhotos | null | undefined,
  step: string,
  type: ChecklistType,
) => submitted?.steps.find((s) => s.step === step && s.type === type)?.images ?? [];
