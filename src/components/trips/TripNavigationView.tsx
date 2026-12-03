"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { ChevronDown, ChevronLeft, ChevronUp, Flag, MapPin, Maximize2, Navigation, Phone } from "lucide-react";

import { fetchGoogleDrivingRoute, isGoogleRoutesConfigured, type GoogleRouteResult } from "@/lib/api/googleRoutes";
import { fixFromPosition, noteRideFix } from "@/lib/rideTimer/rideGps";
import { retryTripTracking } from "@/lib/tracking/tripLocationTracker";
import { useTripTracker } from "@/lib/tracking/useTripTracker";
import { clearPickupArrival, readPickupArrival, writePickupArrival } from "@/lib/utils/pickupArrival";
import { getMapsDirectionsUrl } from "@/lib/utils/deviceActions";
import {
  getBearingDegrees,
  getDistanceMeters,
  getLinearRouteCoordinates,
  isValidCoordinate,
  nearestOnPath,
  ON_ROUTE_METERS,
  type MapCoordinate,
} from "@/lib/utils/geo";
import { formatArrivalTime, formatRouteDistance, formatRouteDuration } from "@/lib/utils/tripRouteFormat";
import { useTheme } from "@/providers/ThemeProvider";
import { Spinner } from "@/components/ui/Spinner";
import { WhatsAppIcon } from "./CallSheet";
import { LiveRouteLayer } from "./LiveRouteLayer";

export type TripNavigationMode = "pickup" | "dropoff";

type TripNavigationViewProps = {
  destinationAddress: string;
  destinationCoordinate: MapCoordinate | null;
  mode: TripNavigationMode;
  onArrived?: () => void;
  /** Keys the saved arrival time, so waiting time survives leaving the app. */
  tripId?: string;
  onBack: () => void;
  onCall?: () => void;
  onEndRide?: () => void;
  onStartRide?: () => void;
  onWhatsapp?: () => void;
  primaryActionLoading?: boolean;
  /** Shown on the primary button while it's busy (defaults to "Updating..."). */
  primaryActionBusyLabel?: string;
  statusLabel: string;
  /** Ride counter and pause controls, shown in the bottom sheet during the ride. */
  timerSlot?: ReactNode;
};

type PermissionState = "checking" | "granted" | "denied";
type CameraMode = "follow" | "overview" | "free";
type DriverFix = MapCoordinate & { heading: number | null; speed: number | null; timestamp: number };

const DEFAULT_CENTER: MapCoordinate = { latitude: 6.5244, longitude: 3.3792 };
/** Further than this from the route, the driver has left it and gets a new one. */
const OFF_ROUTE_METERS = 50;
/** Wait at least this long between re-routes, so a wobbly GPS fix can't hammer Google. */
const MIN_REROUTE_GAP_MS = 8_000;
/** Without a road route yet (an error or no signal), try again this often. */
const ROUTE_RETRY_MS = 15_000;
/** Even on the route, refresh it this often so traffic changes reach the ETA and the road choice. */
const TRAFFIC_REFRESH_MS = 3 * 60_000;
const FALLBACK_SPEED_METERS_PER_SECOND = 8.3;
const ARRIVAL_NUDGE_METERS = 150;

// OpenStreetMap's public tiles need no key. Dark mode applies a CSS night filter to the
// tile pane (see globals.css) instead of a separate dark tile set.
const TILES_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const toLatLng = (coordinate: MapCoordinate): [number, number] => [coordinate.latitude, coordinate.longitude];

const getFallbackRoute = ({
  destination,
  origin,
}: {
  destination: MapCoordinate | null;
  origin: MapCoordinate | null;
}): GoogleRouteResult | null => {
  if (!origin || !destination) {
    return null;
  }
  const estimatedDistanceMeters = getDistanceMeters(origin, destination) * 1.35;
  return {
    distanceMeters: estimatedDistanceMeters,
    durationSeconds: estimatedDistanceMeters / FALLBACK_SPEED_METERS_PER_SECOND,
    polylineCoordinates: getLinearRouteCoordinates(origin, destination),
  };
};

const shortPlace = (address: string) => address.split(",")[0]?.trim() || address;

const formatWaitingTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

/* ------------------------------------------------------------------ markers */
const createDestinationIcon = ({
  mode,
  title,
  subtitle,
  night,
}: {
  mode: TripNavigationMode;
  title: string;
  subtitle: string;
  night: boolean;
}) => {
  const pickup = mode === "pickup";
  const color = pickup ? "#0673FF" : "#101928";
  const chipBg = night ? "rgba(17,24,39,0.92)" : "rgba(255,255,255,0.94)";
  const chipText = night ? "#F8FAFC" : "#101928";
  const chipSub = night ? "#A6B3C8" : "#667185";
  const escape = (value: string) => value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

  return L.divIcon({
    className: "leaflet-div-icon",
    iconSize: [220, 76],
    iconAnchor: [110, 76],
    html: `<div style="display:flex;flex-direction:column;align-items:center;width:220px;">
      <div style="max-width:220px;background:${chipBg};border:1px solid rgba(16,25,40,0.08);border-radius:12px;padding:6px 11px;box-shadow:0 4px 10px rgba(16,25,40,0.16);font-family:inherit;">
        <div style="color:${chipText};font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escape(title)}</div>
        <div style="color:${chipSub};font-size:11px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escape(subtitle)}</div>
      </div>
      <div style="width:2px;height:8px;background:${color};opacity:.5;"></div>
      <div style="width:24px;height:24px;border-radius:${pickup ? "12px" : "8px"};background:${color};border:4px solid #fff;box-shadow:0 2px 6px rgba(16,25,40,0.3);"></div>
    </div>`,
  });
};

/* ------------------------------------------------------------------ map helpers */
const MapCamera = ({
  cameraMode,
  driverCoordinate,
  overview,
  onUserPan,
}: {
  cameraMode: CameraMode;
  driverCoordinate: MapCoordinate | null;
  overview: MapCoordinate[];
  onUserPan: () => void;
}) => {
  const map = useMap();

  useMapEvents({
    dragstart: onUserPan,
  });

  useEffect(() => {
    if (cameraMode === "follow" && driverCoordinate) {
      map.panTo(toLatLng(driverCoordinate), { animate: true, duration: 0.8 });
      if (map.getZoom() < 15) {
        map.setZoom(16);
      }
    }
  }, [cameraMode, driverCoordinate?.latitude, driverCoordinate?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cameraMode === "overview" && overview.length >= 2) {
      map.fitBounds(L.latLngBounds(overview.map(toLatLng)), { padding: [60, 60], animate: true });
    } else if (cameraMode === "overview" && overview.length === 1) {
      map.setView(toLatLng(overview[0]), 15);
    }
  }, [cameraMode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Leaflet needs a nudge after the container animates in.
    const id = setTimeout(() => map.invalidateSize(), 150);
    return () => clearTimeout(id);
  }, [map]);

  return null;
};

const PulseDot = ({ color }: { color: string }) => (
  <span className="relative flex h-2.5 w-2.5 items-center justify-center">
    <span className="absolute h-2.5 w-2.5 rounded-full" style={{ background: color, animation: "pulse-ring 1.6s ease-out infinite" }} />
    <span className="h-2 w-2 rounded-full" style={{ background: color }} />
  </span>
);

/* ------------------------------------------------------------------ the view */
export const TripNavigationView = ({
  destinationAddress,
  destinationCoordinate,
  mode,
  onArrived,
  onBack,
  onCall,
  onEndRide,
  onStartRide,
  onWhatsapp,
  primaryActionLoading,
  primaryActionBusyLabel,
  statusLabel,
  timerSlot,
  tripId,
}: TripNavigationViewProps) => {
  const { isDark } = useTheme();
  const tracker = useTripTracker();
  const trackerSharing = tracker.status === "sharing" && tracker.lastFix !== null;
  const lastRouteAskRef = useRef<{ at: number; destination: string }>({ at: 0, destination: "" });
  const lastFixRef = useRef<DriverFix | null>(null);
  const [heading, setHeading] = useState(0);
  const [permissionState, setPermissionState] = useState<PermissionState>("checking");
  const [ownFix, setOwnFix] = useState<DriverFix | null>(null);
  const [route, setRoute] = useState<GoogleRouteResult | null>(null);
  const [routeSource, setRouteSource] = useState<"google" | "fallback" | null>(null);
  const [isRouteLoading, setRouteLoading] = useState(false);
  const [arrivedAt, setArrivedAt] = useState<number | null>(() => (mode === "pickup" ? readPickupArrival(tripId) : null));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [routeFetchedAt, setRouteFetchedAt] = useState(() => Date.now());
  // Folds the bottom sheet down to its headline and buttons for a bigger map.
  const [isSheetCollapsed, setSheetCollapsed] = useState(false);
  const isWaiting = arrivedAt !== null;
  const waitingSeconds = arrivedAt === null ? 0 : Math.max(0, Math.floor((nowMs - arrivedAt) / 1000));
  const [cameraMode, setCameraMode] = useState<CameraMode>("follow");

  const fix: DriverFix | null = trackerSharing && tracker.lastFix ? tracker.lastFix : ownFix;
  const driverCoordinate = useMemo(
    () => (fix ? { latitude: fix.latitude, longitude: fix.longitude } : null),
    [fix?.latitude, fix?.longitude], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Own GPS stream when the trip tracker isn't already running one.
  useEffect(() => {
    if (trackerSharing) {
      setPermissionState("granted");
      return;
    }
    if (!("geolocation" in navigator)) {
      setPermissionState("denied");
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setPermissionState("granted");
        // Keeps a fresh fix ready for Start / End ride evidence.
        noteRideFix(fixFromPosition(position));
        setOwnFix({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          heading: position.coords.heading != null && position.coords.heading >= 0 ? position.coords.heading : null,
          speed: position.coords.speed != null && position.coords.speed >= 0 ? position.coords.speed : null,
          timestamp: position.timestamp,
        });
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          setPermissionState("denied");
        }
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [trackerSharing]);

  // Heading: the device's when moving, direction of travel otherwise.
  useEffect(() => {
    if (!fix) return;
    const prev = lastFixRef.current;
    if (fix.heading != null && (fix.speed == null || fix.speed > 1)) {
      setHeading(fix.heading);
    } else if (prev && getDistanceMeters(prev, fix) > 6) {
      setHeading(getBearingDegrees(prev, fix));
    }
    lastFixRef.current = fix;
  }, [fix?.latitude, fix?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setRouteFetchedAt(Date.now());
  }, [route]);

  // Waiting time is derived from the saved arrival time, so refresh it every
  // second and again as soon as the app comes back to the foreground.
  const hasRoute = route !== null;
  useEffect(() => {
    if (!isWaiting && !hasRoute) return;
    const tick = () => setNowMs(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, [isWaiting, hasRoute]);

  // Once the ride has started the pickup arrival no longer applies.
  useEffect(() => {
    if (mode === "dropoff") {
      clearPickupArrival(tripId);
      setArrivedAt(null);
    }
  }, [mode, tripId]);

  const routeRef = useRef(route);
  routeRef.current = route;
  const routeSourceRef = useRef(routeSource);
  routeSourceRef.current = routeSource;
  const headingRef = useRef(heading);
  headingRef.current = heading;
  const destinationKey = isValidCoordinate(destinationCoordinate)
    ? `${destinationCoordinate.latitude.toFixed(5)},${destinationCoordinate.longitude.toFixed(5)}`
    : "";
  const destinationKeyRef = useRef(destinationKey);
  destinationKeyRef.current = destinationKey;

  // Route, like a sat-nav: one road route from Google, kept while the driver follows it (the line
  // just shrinks behind the car), re-fetched when they leave it, and quietly refreshed every few
  // minutes for traffic. The straight-line estimate is only a stand-in until a road route arrives.
  useEffect(() => {
    if (!destinationKey || !isValidCoordinate(destinationCoordinate)) {
      setRoute(null);
      setRouteSource(null);
      return;
    }
    const origin = driverCoordinate;
    if (!origin) return; // no GPS fix yet: nothing to route from
    const fallbackRoute = getFallbackRoute({ destination: destinationCoordinate, origin });
    if (!isGoogleRoutesConfigured()) {
      setRoute(fallbackRoute);
      setRouteSource(fallbackRoute ? "fallback" : null);
      return;
    }

    const current = routeRef.current;
    const onGoogleRoute = routeSourceRef.current === "google" && current !== null;
    const asked = lastRouteAskRef.current;
    const since = Date.now() - asked.at;
    const sameDestination = asked.destination === destinationKey;
    let offRoute = false;
    let needed: boolean;
    if (!sameDestination) {
      needed = true;
    } else if (!onGoogleRoute) {
      needed = since > ROUTE_RETRY_MS;
    } else {
      offRoute = nearestOnPath(current.polylineCoordinates, origin).distance > OFF_ROUTE_METERS;
      needed = (offRoute && since > MIN_REROUTE_GAP_MS) || since > TRAFFIC_REFRESH_MS;
    }
    if (!needed) {
      if (!current) {
        setRoute(fallbackRoute);
        setRouteSource(fallbackRoute ? "fallback" : null);
      }
      return;
    }

    lastRouteAskRef.current = { at: Date.now(), destination: destinationKey };
    // The spinner is for a first route or a re-route, not the quiet traffic refresh.
    const visible = !onGoogleRoute || offRoute || !sameDestination;
    if (visible) setRouteLoading(true);
    if (!current || !sameDestination) {
      setRoute(fallbackRoute);
      setRouteSource(fallbackRoute ? "fallback" : null);
    }
    // Not cancelled when the car moves on: the answer is still the road it's on.
    fetchGoogleDrivingRoute({ destination: destinationCoordinate, heading: headingRef.current, origin })
      .then((next) => {
        if (destinationKeyRef.current !== destinationKey) return;
        if (next && next.polylineCoordinates.length >= 2) {
          setRoute(next);
          setRouteSource("google");
        }
      })
      .catch(() => {
        // Keep whatever route is showing; a later fix tries again after ROUTE_RETRY_MS.
      })
      .finally(() => {
        if (visible) setRouteLoading(false);
      });
  }, [destinationKey, driverCoordinate]); // eslint-disable-line react-hooks/exhaustive-deps

  // How far along the road route the car is, so distance and ETA count down with real progress.
  const progress = useMemo(() => {
    const path = route?.polylineCoordinates;
    if (routeSource !== "google" || !path || path.length < 2 || !driverCoordinate) return null;
    const hit = nearestOnPath(path, driverCoordinate);
    return hit.distance <= ON_ROUTE_METERS * 2 ? hit : null;
  }, [route, routeSource, driverCoordinate]);
  const overviewCoordinates = useMemo(
    () => [driverCoordinate, destinationCoordinate, ...(route?.polylineCoordinates ?? [])].filter(isValidCoordinate),
    [destinationCoordinate, driverCoordinate, route],
  );
  const initialCenter = useMemo(
    () => driverCoordinate ?? (isValidCoordinate(destinationCoordinate) ? destinationCoordinate : DEFAULT_CENTER),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const distanceToDestination =
    driverCoordinate && isValidCoordinate(destinationCoordinate)
      ? getDistanceMeters(driverCoordinate, destinationCoordinate)
      : null;
  const nearPickup =
    mode === "pickup" && !isWaiting && distanceToDestination !== null && distanceToDestination <= ARRIVAL_NUDGE_METERS;

  // The route is only refetched after the car moves, so count the ETA down
  // between refreshes instead of leaving it frozen.
  const remainingRouteMeters =
    route?.distanceMeters != null
      ? Math.max(0, route.distanceMeters - (progress?.along ?? 0))
      : undefined;
  // On the route: the traffic-aware time scaled by the share of the road still to drive (it holds
  // still in a jam, and the traffic refresh corrects it). Off it: count down from the last fetch.
  const remainingRouteSeconds =
    route?.durationSeconds != null
      ? progress && route.distanceMeters
        ? Math.max(0, Math.round(route.durationSeconds * ((remainingRouteMeters ?? 0) / route.distanceMeters)))
        : Math.max(0, route.durationSeconds - Math.floor((nowMs - routeFetchedAt) / 1000))
      : undefined;
  const durationLabel = formatRouteDuration(remainingRouteSeconds) ?? "--";
  const distanceLabel = formatRouteDistance(remainingRouteMeters) ?? "--";
  const arrivalLabel = formatArrivalTime(remainingRouteSeconds) ?? "--";
  const routeHint =
    routeSource === "fallback" ? "Estimated route" : routeSource === "google" ? "Live traffic route" : "Preparing route";
  const primaryActionLabel =
    mode === "pickup" ? (isWaiting ? "Start Ride" : nearPickup ? "I've arrived" : "Arrived") : "End Ride";
  const chipTitle =
    mode === "pickup"
      ? remainingRouteSeconds
        ? `Pickup · ${formatRouteDuration(remainingRouteSeconds)}`
        : "Pickup"
      : remainingRouteSeconds
        ? `Drop-off · ${formatRouteDuration(remainingRouteSeconds)}`
        : "Drop-off";

  const sharing = (() => {
    if (tracker.problem === "permission") {
      return {
        tone: "#D92D20",
        label: "Location is off, so your passenger can't see you. Turn it on, then tap to share again",
        onRetry: retryTripTracking,
      };
    }
    if (tracker.problem === "unsupported") {
      return { tone: "#D92D20", label: "This browser can't share your location." };
    }
    if (tracker.problem === "offline") {
      return {
        tone: "#F79009",
        label: tracker.pendingFixes ? `Offline · ${tracker.pendingFixes} updates waiting to send` : "Offline · will resume automatically",
      };
    }
    if (tracker.status === "sharing") {
      return { tone: "#12B76A", label: "Live with your passenger · keep this screen open" };
    }
    if (tracker.status === "starting") {
      return { tone: "#98A2B3", label: "Starting live location…" };
    }
    return null;
  })();

  const handlePrimaryAction = () => {
    if (primaryActionLoading) return;
    if (mode === "dropoff") {
      onEndRide?.();
      return;
    }
    if (isWaiting) {
      onStartRide?.();
      return;
    }
    const arrivalTime = Date.now();
    writePickupArrival(tripId, arrivalTime);
    setNowMs(arrivalTime);
    setArrivedAt(arrivalTime);
    onArrived?.();
  };

  const directionsUrl = getMapsDirectionsUrl({
    destinationAddress,
    destinationLat: destinationCoordinate?.latitude,
    destinationLng: destinationCoordinate?.longitude,
    originLat: driverCoordinate?.latitude,
    originLng: driverCoordinate?.longitude,
  });

  const destinationIcon = useMemo(
    () =>
      createDestinationIcon({
        mode,
        title: isWaiting && mode === "pickup" ? "You're here" : chipTitle,
        subtitle: shortPlace(destinationAddress),
        night: isDark,
      }),
    [chipTitle, destinationAddress, isDark, isWaiting, mode],
  );
  const routeColor = isDark ? "#4F9BFF" : "#0673FF";

  return (
    <div className="relative h-app w-full overflow-hidden bg-bg">
      <MapContainer
        center={toLatLng(initialCenter)}
        zoom={driverCoordinate ? 16 : 13}
        zoomControl={false}
        attributionControl
        className={`absolute inset-0 z-0 h-full w-full ${isDark ? "map-night" : ""}`}
      >
        <TileLayer url={TILES_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />
        <MapCamera
          cameraMode={cameraMode}
          driverCoordinate={driverCoordinate}
          overview={overviewCoordinates}
          onUserPan={() => setCameraMode("free")}
        />
        <LiveRouteLayer
          route={route?.polylineCoordinates ?? null}
          estimated={routeSource === "fallback"}
          car={driverCoordinate}
          heading={heading}
          color={routeColor}
          night={isDark}
        />
        {isValidCoordinate(destinationCoordinate) && (
          <Marker position={toLatLng(destinationCoordinate)} icon={destinationIcon} zIndexOffset={200} />
        )}
      </MapContainer>

      {/* Top chrome */}
      <div className="pointer-events-none absolute inset-x-4 z-10" style={{ top: "calc(var(--safe-top) + 8px)" }}>
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="glass pressable pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full text-text shadow-float"
            aria-label="Back"
          >
            <ChevronLeft size={24} />
          </button>
          <button
            type="button"
            onClick={() => setCameraMode(cameraMode === "follow" ? "overview" : "follow")}
            className="glass pressable pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full text-text shadow-float"
            aria-label={cameraMode === "follow" ? "Show the whole route" : "Follow my car"}
          >
            {cameraMode === "follow" ? <Maximize2 size={19} /> : <Navigation size={19} />}
          </button>
        </div>

        <div className="pointer-events-auto flex items-center rounded-2xl bg-[rgba(17,24,39,0.96)] px-5 py-4 shadow-float">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white">
            {mode === "pickup" ? <Navigation size={22} /> : <Flag size={22} />}
          </span>
          <div className="ml-4 min-w-0 flex-1">
            <p className="text-caption text-[#9FB0C8]">{mode === "pickup" ? "Head to pickup" : "Head to drop-off"}</p>
            <p className="text-headline mt-0.5 truncate text-white">{shortPlace(destinationAddress)}</p>
          </div>
          <div className="ml-3 text-right">
            <p className="text-[18px] font-bold text-white">
              {formatRouteDistance(remainingRouteMeters ?? distanceToDestination ?? undefined) ?? "--"}
            </p>
            <p className="text-[11px] text-[#9FB0C8]">{durationLabel}</p>
          </div>
        </div>

        {sharing &&
          ("onRetry" in sharing ? (
            // Tappable: after turning location back on, the driver can restart sharing at once.
            <button
              type="button"
              onClick={sharing.onRetry}
              className="glass pressable pointer-events-auto mt-3 flex max-w-full items-start gap-2 rounded-2xl px-3.5 py-2 text-left shadow-float"
            >
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: sharing.tone }} />
              <span className="text-caption font-medium text-text">{sharing.label}</span>
            </button>
          ) : (
            <div className="glass pointer-events-auto mt-3 inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-2 shadow-float">
              {sharing.tone === "#12B76A" ? (
                <PulseDot color={sharing.tone} />
              ) : (
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: sharing.tone }} />
              )}
              <span className="text-caption truncate font-medium text-text">{sharing.label}</span>
            </div>
          ))}
      </div>

      {cameraMode === "free" && driverCoordinate && (
        <button
          type="button"
          onClick={() => setCameraMode("follow")}
          className="glass pressable anim-rise-in absolute left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2.5 shadow-float"
          style={{ bottom: `calc(var(--safe-bottom) + ${isSheetCollapsed ? 190 : 262}px)` }}
        >
          <Navigation size={15} className="text-accent" />
          <span className="text-footnote font-semibold text-text">Re-center</span>
        </button>
      )}

      {isRouteLoading && (
        <div
          className="glass absolute left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 shadow-float"
          style={{ top: "calc(var(--safe-top) + 190px)" }}
        >
          <Spinner size={14} className="text-accent" />
          <span className="text-caption text-text-2">Updating route</span>
        </div>
      )}

      {/* Bottom sheet */}
      <div
        className="absolute inset-x-0 bottom-0 z-10 rounded-t-[28px] bg-bg-elevated px-6 pt-3 shadow-sheet"
        style={{ paddingBottom: "calc(var(--safe-bottom) + 20px)" }}
      >
        <button
          type="button"
          onClick={() => setSheetCollapsed((value) => !value)}
          aria-expanded={!isSheetCollapsed}
          aria-label={isSheetCollapsed ? "Show trip details" : "Hide trip details"}
          className="pressable-soft -mt-3 mb-1 flex w-full flex-col items-center gap-0.5 pt-3 pb-1"
        >
          <span className="h-1.5 w-11 rounded-full bg-border-strong" />
          {isSheetCollapsed ? <ChevronUp size={16} className="text-text-3" /> : <ChevronDown size={16} className="text-text-3" />}
        </button>

        <div className="flex items-start justify-between">
          <div className="min-w-0 flex-1 pr-3">
            <p className="text-caption text-text-3">
              {mode === "pickup" ? (isWaiting ? "Waiting for your passenger" : "Arriving in") : "To drop-off"}
            </p>
            <div className="mt-0.5 flex items-end">
              <p className="text-[30px] leading-none font-bold tabular-nums text-text">
                {isWaiting && mode === "pickup" ? formatWaitingTime(waitingSeconds) : durationLabel}
              </p>
              {!(isWaiting && mode === "pickup") && (
                <p className="text-footnote mb-0.5 ml-2 font-medium text-text-3">
                  {distanceLabel} · {arrivalLabel}
                </p>
              )}
            </div>
          </div>
          <span
            className={`mt-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-white uppercase ${
              /paused|extra/i.test(statusLabel) ? "bg-warning" : "bg-success"
            }`}
          >
            {statusLabel}
          </span>
        </div>

        {!isSheetCollapsed && (
        <div className="text-caption mt-1 flex flex-wrap items-center gap-x-2 text-text-4">
          <span>{routeHint}</span>
          {permissionState === "denied" && <span className="text-danger">Location permission needed</span>}
          {!isValidCoordinate(destinationCoordinate) && <span className="text-danger">Destination coordinates missing</span>}
          {directionsUrl && (
            <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-accent">
              Open in Google Maps
            </a>
          )}
        </div>
        )}

        {nearPickup && !isSheetCollapsed && (
          <div className="anim-rise-in mt-4 flex items-center gap-2 rounded-2xl border border-success/30 bg-success-soft px-4 py-3">
            <MapPin size={16} className="shrink-0 text-success" />
            <p className="text-footnote font-medium text-success-text">
              You&apos;re at the pickup point. Let your passenger know you&apos;ve arrived.
            </p>
          </div>
        )}

        {timerSlot && !isSheetCollapsed && <div className="mt-4">{timerSlot}</div>}

        <div className={`flex items-center gap-4 ${isSheetCollapsed ? "mt-3" : "mt-5"}`}>
          <button
            type="button"
            onClick={onCall}
            className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-navy-mid dark:text-accent"
            aria-label="Call passenger"
          >
            <Phone size={18} />
          </button>
          <button
            type="button"
            onClick={onWhatsapp}
            className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-[#25D366]"
            aria-label="WhatsApp passenger"
          >
            <WhatsAppIcon size={22} />
          </button>
          <button
            type="button"
            disabled={primaryActionLoading}
            onClick={handlePrimaryAction}
            className={`pressable flex h-12 flex-1 items-center justify-center rounded-xl text-[15px] font-semibold text-white ${
              nearPickup ? "bg-success" : "bg-[#E32636]"
            } ${primaryActionLoading ? "opacity-60" : ""}`}
          >
            {primaryActionLoading ? (primaryActionBusyLabel ?? "Updating...") : primaryActionLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
