"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";

import {
  getBearingDegrees,
  getDistanceMeters,
  getRemainingRoute,
  nearestOnPath,
  ON_ROUTE_METERS,
  slicePath,
  type MapCoordinate,
} from "@/lib/utils/geo";

type LiveRouteLayerProps = {
  /** The road route to the destination, or null while there isn't one. */
  route: MapCoordinate[] | null;
  /** A straight-line estimate rather than a real road route: drawn dashed. */
  estimated: boolean;
  /** The driver's latest GPS fix. */
  car: MapCoordinate | null;
  /** Heading from the device or the direction of travel. */
  heading: number;
  color: string;
  night: boolean;
};

const toLatLng = (c: MapCoordinate): L.LatLngTuple => [c.latitude, c.longitude];

const angleDelta = (from: number, to: number) => {
  let d = (((to - from) % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
};

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const carHtml = (night: boolean) => `<div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
  <span style="position:absolute;inset:0;border-radius:50%;background:${night ? "rgba(79,155,255,0.25)" : "rgba(6,115,255,0.18)"};"></span>
  <span data-rotor style="width:28px;height:28px;border-radius:50%;background:#0673FF;border:3px solid #fff;box-shadow:0 2px 8px rgba(16,25,40,0.35);display:flex;align-items:center;justify-content:center;will-change:transform;">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="#fff"><path d="M12 2 4 20l8-4 8 4z"/></svg>
  </span>
</div>`;

/**
 * The route ahead and the driver's car, drawn the way ride-hailing apps do: the car sits on the road
 * and glides along it between GPS fixes (round corners, not across them), its nose follows the road,
 * and the route line shrinks from under the car on every frame.
 */
export const LiveRouteLayer = ({ route, estimated, car, heading, color, night }: LiveRouteLayerProps) => {
  const map = useMap();
  const lines = useRef<L.Polyline[]>([]);
  const marker = useRef<L.Marker | null>(null);
  const shown = useRef<MapCoordinate | null>(null);
  const shownHeading = useRef(heading);
  const frame = useRef(0);
  const lastFixAt = useRef(0);
  const routeRef = useRef(route);
  routeRef.current = route;

  const rotor = () => marker.current?.getElement()?.querySelector<HTMLElement>("[data-rotor]") ?? null;
  const applyHeading = () => {
    const el = rotor();
    if (el) el.style.transform = `rotate(${shownHeading.current}deg)`;
  };
  const drawRoute = (p: MapCoordinate | null) => {
    const path = routeRef.current ?? [];
    const ahead = getRemainingRoute(path, p);
    const latLngs = ahead.length > 1 ? ahead.map(toLatLng) : [];
    lines.current.forEach((line) => line.setLatLngs(latLngs));
  };
  const place = (p: MapCoordinate) => {
    shown.current = p;
    marker.current?.setLatLng(toLatLng(p));
    drawRoute(p);
  };

  // Lines: a soft glow, a white casing and the route itself.
  useEffect(() => {
    lines.current = [
      L.polyline([], { color, weight: 14, opacity: 0.18, lineCap: "round", interactive: false }),
      L.polyline([], { color: "#fff", weight: 9, opacity: 0.9, lineCap: "round", interactive: false }),
      L.polyline([], { color, weight: 6, opacity: 1, lineCap: "round", interactive: false }),
    ];
    lines.current.forEach((line) => line.addTo(map));
    drawRoute(shown.current);
    return () => {
      lines.current.forEach((line) => line.remove());
      lines.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    const [glow, , main] = lines.current;
    glow?.setStyle({ color });
    main?.setStyle({ color, dashArray: estimated ? "12 10" : undefined });
  }, [color, estimated]);

  // A new route: redraw it from wherever the car is shown right now.
  useEffect(() => {
    drawRoute(shown.current);
  }, [route]);

  // The car marker.
  useEffect(() => {
    if (!car) return;
    if (!marker.current) {
      marker.current = L.marker(toLatLng(car), {
        icon: L.divIcon({ className: "leaflet-div-icon", iconSize: [44, 44], iconAnchor: [22, 22], html: carHtml(night) }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 300,
      }).addTo(map);
      shown.current = car;
      shownHeading.current = heading;
      applyHeading();
      drawRoute(car);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [car, map]);

  useEffect(() => {
    marker.current?.setIcon(
      L.divIcon({ className: "leaflet-div-icon", iconSize: [44, 44], iconAnchor: [22, 22], html: carHtml(night) }),
    );
    applyHeading();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [night]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      marker.current?.remove();
      marker.current = null;
    },
    [],
  );

  // Each fix: glide there, along the road when the car is on the route.
  useEffect(() => {
    if (!car || !marker.current) return;
    cancelAnimationFrame(frame.current);
    const now = performance.now();
    const gap = lastFixAt.current ? now - lastFixAt.current : 0;
    lastFixAt.current = now;
    const from = shown.current;
    const path = routeRef.current;

    let target = car;
    let via: MapCoordinate[] | null = null;
    if (path && path.length >= 2 && !estimated) {
      const b = nearestOnPath(path, car);
      if (b.distance <= ON_ROUTE_METERS) {
        target = b.point;
        const a = from ? nearestOnPath(path, from) : null;
        if (a && a.distance <= ON_ROUTE_METERS && b.along >= a.along && b.along - a.along < 1500) {
          via = slicePath(path, a, b);
        }
      }
    }

    const duration = Math.min(Math.max(gap * 0.9, 300), 3000);
    if (!from || getDistanceMeters(from, target) > 1500 || !gap || prefersReducedMotion()) {
      if (via && via.length >= 2) shownHeading.current = getBearingDegrees(via[via.length - 2], via[via.length - 1]);
      else shownHeading.current = heading;
      place(target);
      applyHeading();
      return;
    }

    const points = via && via.length > 2 ? via : [from, target];
    const cum = [0];
    for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + getDistanceMeters(points[i - 1], points[i]));
    const total = cum[cum.length - 1];
    if (total < 0.5) {
      shownHeading.current += angleDelta(shownHeading.current, heading) * 0.5;
      applyHeading();
      return;
    }
    const start = performance.now();
    let seg = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const at = total * k;
      while (seg < points.length - 2 && cum[seg + 1] < at) seg++;
      const a = points[seg];
      const b = points[seg + 1];
      const len = cum[seg + 1] - cum[seg];
      const f = len > 0 ? (at - cum[seg]) / len : 1;
      place({ latitude: a.latitude + (b.latitude - a.latitude) * f, longitude: a.longitude + (b.longitude - a.longitude) * f });
      // Nose down the road when following it; otherwise towards the device heading.
      const want = points.length > 2 && len > 0.5 ? getBearingDegrees(a, b) : heading;
      shownHeading.current += angleDelta(shownHeading.current, want) * 0.18;
      applyHeading();
      if (k < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [car?.latitude, car?.longitude]);

  return null;
};
