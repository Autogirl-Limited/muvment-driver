export type MapCoordinate = {
  latitude: number;
  longitude: number;
};

export const isValidCoordinate = (
  coordinate?: MapCoordinate | null,
): coordinate is MapCoordinate => {
  if (!coordinate) {
    return false;
  }

  return (
    Number.isFinite(coordinate.latitude) &&
    coordinate.latitude >= -90 &&
    coordinate.latitude <= 90 &&
    Number.isFinite(coordinate.longitude) &&
    coordinate.longitude >= -180 &&
    coordinate.longitude <= 180
  );
};

export const toMapCoordinate = ({
  lat,
  lng,
}: {
  lat?: number | null;
  lng?: number | null;
}): MapCoordinate | null => {
  const coordinate = {
    latitude: lat ?? Number.NaN,
    longitude: lng ?? Number.NaN,
  };

  return isValidCoordinate(coordinate) ? coordinate : null;
};

export const decodeGooglePolyline = (encodedPolyline: string): MapCoordinate[] => {
  const coordinates: MapCoordinate[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encodedPolyline.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;

    do {
      byte = encodedPolyline.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encodedPolyline.length);

    latitude += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;

    do {
      byte = encodedPolyline.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encodedPolyline.length);

    longitude += result & 1 ? ~(result >> 1) : result >> 1;

    const coordinate = {
      latitude: latitude / 1e5,
      longitude: longitude / 1e5,
    };

    if (isValidCoordinate(coordinate)) {
      coordinates.push(coordinate);
    }
  }

  return coordinates;
};

export const getDistanceMeters = (
  origin: MapCoordinate,
  destination: MapCoordinate,
) => {
  const earthRadiusMeters = 6371000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(destination.latitude - origin.latitude);
  const longitudeDelta = toRadians(destination.longitude - origin.longitude);
  const originLatitude = toRadians(origin.latitude);
  const destinationLatitude = toRadians(destination.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(originLatitude) *
      Math.cos(destinationLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  const centralAngle =
    2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));

  return earthRadiusMeters * centralAngle;
};

export const getLinearRouteCoordinates = (
  origin: MapCoordinate,
  destination: MapCoordinate,
  steps = 20,
) =>
  Array.from({ length: steps + 1 }, (_, index) => {
    const ratio = index / steps;

    return {
      latitude:
        origin.latitude + (destination.latitude - origin.latitude) * ratio,
      longitude:
        origin.longitude + (destination.longitude - origin.longitude) * ratio,
    };
  });

/** Compass bearing from a to b, in degrees (0 = north, clockwise). */
export const getBearingDegrees = (a: MapCoordinate, b: MapCoordinate) => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b.longitude - a.longitude)) * Math.cos(toRad(b.latitude));
  const x =
    Math.cos(toRad(a.latitude)) * Math.sin(toRad(b.latitude)) -
    Math.sin(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.cos(toRad(b.longitude - a.longitude));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};

export type PathHit = {
  /** Index of the segment's first point. */
  index: number;
  /** The closest point on the path. */
  point: MapCoordinate;
  /** Metres from the query point to the path. */
  distance: number;
  /** Metres along the path to `point`. */
  along: number;
};

/**
 * The closest point on a path (on a segment, not just a vertex), in a local flat projection that
 * is accurate to well under a metre over city distances.
 */
export const nearestOnPath = (path: MapCoordinate[], p: MapCoordinate): PathHit => {
  if (path.length === 1) {
    return { index: 0, point: path[0], distance: getDistanceMeters(path[0], p), along: 0 };
  }
  const kx = 111_320 * Math.cos((p.latitude * Math.PI) / 180);
  const ky = 110_574;
  let best: PathHit = { index: 0, point: path[0] ?? p, distance: Infinity, along: 0 };
  let walked = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const ax = (a.longitude - p.longitude) * kx;
    const ay = (a.latitude - p.latitude) * ky;
    const dx = (b.longitude - p.longitude) * kx - ax;
    const dy = (b.latitude - p.latitude) * ky - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const d = Math.hypot(ax + dx * t, ay + dy * t);
    const segLen = Math.sqrt(len2);
    if (d < best.distance) {
      best = {
        index: i,
        point: {
          latitude: a.latitude + (b.latitude - a.latitude) * t,
          longitude: a.longitude + (b.longitude - a.longitude) * t,
        },
        distance: d,
        along: walked + segLen * t,
      };
    }
    walked += segLen;
  }
  return best;
};

/** The part of a path between two hits on it (from must come before to). */
export const slicePath = (path: MapCoordinate[], from: PathHit, to: PathHit): MapCoordinate[] => [
  from.point,
  ...path.slice(from.index + 1, to.index + 1),
  to.point,
];

/** Within this distance the car is treated as on the route and drawn on the road. */
export const ON_ROUTE_METERS = 35;

/** The route still ahead of the car, starting exactly where the car is, so the line shrinks as it drives. */
export const getRemainingRoute = (route: MapCoordinate[], car: MapCoordinate | null): MapCoordinate[] => {
  if (!car || route.length < 2) {
    return route;
  }
  const hit = nearestOnPath(route, car);
  if (hit.distance > 250) {
    return route;
  }
  const rest = route.slice(hit.index + 1);
  return hit.distance <= ON_ROUTE_METERS ? [hit.point, ...rest] : [car, hit.point, ...rest];
};
