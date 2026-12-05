import type { Card, CityId, Station, Trip } from "./types";

type LatLng = [number, number];
type XY = [number, number];

const R = 6371000;

export function distance(a: LatLng, b: LatLng) {
  const toR = (x: number) => (x * Math.PI) / 180;
  const dLat = toR(b[0] - a[0]);
  const dLng = toR(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function hull(points: XY[]): XY[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: XY[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: XY[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function smooth(poly: XY[], times = 2): XY[] {
  let out = poly;
  for (let t = 0; t < times; t++) {
    const next: XY[] = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = out[(i + 1) % out.length];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out = next;
  }
  return out;
}

// Dibuja una zona "más o menos": la envolvente de sus lugares y estaciones, con un margen y bordes redondeados.
export function zoneShape(points: LatLng[], margin = 280): LatLng[] {
  if (!points.length) return [];
  const lat0 = points.reduce((s, p) => s + p[0], 0) / points.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const toXY = ([lat, lng]: LatLng): XY => [((lng * Math.PI) / 180) * R * k, ((lat * Math.PI) / 180) * R];
  const toLL = ([x, y]: XY): LatLng => [((y / R) * 180) / Math.PI, ((x / (R * k)) * 180) / Math.PI];
  const ring: XY[] = [];
  for (const p of points) {
    const [x, y] = toXY(p);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ring.push([x + Math.cos(a) * margin, y + Math.sin(a) * margin]);
    }
  }
  return smooth(hull(ring)).map(toLL);
}

export type Zone = { id: string; name: string; short: string; shape: LatLng[]; center: LatLng; stations: Station[]; far: boolean };

export function shortZoneName(name: string) {
  let s = name.split(" (")[0].split(":")[0];
  if (s.length > 24) s = s.split(",")[0];
  return s;
}

export function buildZones(trip: Trip, city: CityId, cards: Card[], stations: Station[]): Zone[] {
  const info = trip.cities.find((c) => c.id === city)!;
  const base: LatLng = [info.base.lat, info.base.lng];
  return Object.entries(trip.zones[city]).map(([id, name]) => {
    const inZone = cards.filter((c) => c.zone === id);
    // Las paradas lejanas (un barco que sale del centro, por ejemplo) no estiran la zona.
    const pts: LatLng[] = inZone.flatMap((c) => [
      [c.lat, c.lng] as LatLng,
      ...c.stops.filter((s) => distance([c.lat, c.lng], [s.lat, s.lng]) < 3000).map((s) => [s.lat, s.lng] as LatLng),
    ]);
    const centroid: LatLng = pts.length ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] : base;
    const zoneStations = stations.filter((s) => s.zones.includes(id));
    const near = zoneStations.filter((s) => !pts.length || distance(centroid, [s.lat, s.lng]) < 2500);
    const all = [...pts, ...near.map((s) => [s.lat, s.lng] as LatLng)];
    const center: LatLng = all.length ? [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length] : base;
    return {
      id,
      name,
      short: shortZoneName(name),
      shape: zoneShape(all, all.length > 2 ? 260 : 400),
      center,
      stations: zoneStations,
      far: distance(base, center) > 15000,
    };
  });
}
