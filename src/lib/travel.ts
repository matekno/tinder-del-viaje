// Cuánto se tarda de un lugar a otro, y cómo ir. No sale de internet: se calcula con las estaciones y las líneas reales
// de cada ciudad (data/transporte.json) y tiempos típicos de caminar, esperar, viajar y hacer combinación.
// Los números se ajustaron contra el planificador oficial de Londres (TfL) en 20 pares de lugares: ver scripts/traslados.ts.
// Para Abbey Road desde Queensway da lo mismo que el planificador: media hora. Antes era una fórmula por distancia y daba 18.
import transporte from "../../data/transporte.json";
import { distance } from "./geo";
import type { CityId, Line, Station, Transport } from "./types";

type LatLng = [number, number];
const net = transporte as unknown as Transport;

// Un tramo en subte, tren, tranvía o barco.
export type Ride = { line: string; color: string; dark?: boolean; from: string; to: string };
export type Travel = {
  minutes: number; // lo que se cuenta en el plan, yendo como conviene (mode)
  mode: "caminando" | "transporte" | "tren";
  meters: number; // en línea recta
  // Las tres formas de ir, para poder elegir. transit es null si no conviene o no hay.
  walk?: number;
  transit?: number | null;
  car?: number;
  rides?: Ride[]; // qué tomar, si se va en transporte (vacío: en bus)
};

const STREET = 1.3; // las calles no van en línea recta
const PACE = 80; // metros por minuto caminando
const ENTER = 2; // de la puerta de la estación al andén
const LEAVE = 2; // del andén a la calle
const CHANGE = 4; // combinación: caminar entre andenes y esperar el otro
const TO_STATION = 1600; // hasta dónde vale la pena caminar a una estación
const FAR = 15000; // más lejos que esto es excursión: se va en tren
export const WALKABLE = 20; // hasta acá se va caminando aunque el transporte tarde un poco menos

// Metros por minuto en línea recta (ya con las paradas y las curvas) y cuánto se espera el primero.
type Pace = { speed: number; wait: number };
const METRO: Pace = { speed: 450, wait: 3 };
const PACES: Record<string, Pace> = {
  circle: { speed: 320, wait: 5 },
  district: { speed: 340, wait: 4 },
  hammersmith: { speed: 340, wait: 5 },
  elizabeth: { speed: 750, wait: 4 },
  dlr: { speed: 450, wait: 4 },
  overground: { speed: 450, wait: 6 },
  rerA: { speed: 750, wait: 4 },
  rerB: { speed: 650, wait: 5 },
  rerC: { speed: 500, wait: 7 },
  s: { speed: 550, wait: 4 },
  hev: { speed: 500, wait: 7 },
  northern: { speed: 450, wait: 4 },
  wirral: { speed: 500, wait: 7 },
  metrolink: { speed: 350, wait: 6 },
  tram: { speed: 230, wait: 5 },
  bus: { speed: 200, wait: 6 },
  barco: { speed: 280, wait: 10 },
  ferry: { speed: 200, wait: 15 },
  funicular: { speed: 150, wait: 8 },
  tren: { speed: 900, wait: 12 },
};
// En París las estaciones están más cerca unas de otras que en el resto: el metro avanza más lento.
const paceOf = (city: CityId, line: string): Pace => PACES[line] ?? (city === "paris" ? { speed: line === "m1" || line === "m14" ? 450 : 350, wait: 3 } : METRO);

// Líneas con ramales: se viaja directo solo entre estaciones del mismo grupo (de Bayswater a South Kensington va la Circle,
// no la District). Lo que no está en ninguna lista queda afuera de esa línea.
const BRANCHES: Partial<Record<CityId, Record<string, string[][]>>> = {
  londres: {
    district: [
      ["paddington", "bayswater", "notting-hill-gate", "high-street-kensington", "earls-court"],
      ["kew-gardens", "earls-court", "south-kensington", "sloane-square", "victoria", "st-jamess-park", "westminster", "embankment", "tower-hill"],
    ],
    northern: [
      ["hampstead", "chalk-farm", "camden-town", "euston", "tottenham-court-road", "leicester-square", "charing-cross", "embankment", "waterloo"],
      ["hampstead", "chalk-farm", "camden-town", "euston", "kings-cross", "bank", "london-bridge"],
    ],
    dlr: [["bank", "canary-wharf", "cutty-sark"], ["canary-wharf", "stratford"]],
    tren: [],
  },
  paris: { tren: [] },
  berlin: {
    s: [
      ["zoologischer-garten", "hauptbahnhof", "friedrichstrasse", "hackescher-markt", "alexanderplatz", "jannowitzbruecke", "ostbahnhof", "warschauer-strasse", "ostkreuz", "messe-sud", "heerstrasse", "potsdam-hbf"],
      ["ostkreuz", "treptower-park", "tempelhof", "gesundbrunnen"],
      ["potsdamer-platz", "brandenburger-tor", "friedrichstrasse", "gesundbrunnen", "oranienburg"],
      ["alexanderplatz", "jannowitzbruecke", "ostbahnhof", "warschauer-strasse", "ostkreuz", "treptower-park"],
    ],
    tren: [],
  },
  liverpool: { tren: [["manchester-oxford-road", "manchester-victoria"]], bus: [], ferry: [], northern: [["liverpool-central", "moorfields", "brunswick", "sandhills", "blundellsands"]] },
  praga: { tren: [] },
  budapest: { bus: [], tram: [["blaha", "oktogon", "margit-hid"], ["szent-gellert", "fovam"]] },
};
function sameBranch(city: CityId, line: string, a: string, b: string) {
  const groups = BRANCHES[city]?.[line];
  return !groups || groups.some((g) => g.includes(a) && g.includes(b));
}

type Leg = { line: string; from: number; to: number };
type Path = { minutes: number; legs: Leg[] }; // andén a andén, con la espera
type Network = { city: CityId; stations: Station[]; lines: Record<string, Line>; paths: (Path | null)[][] };

const stop = (s: Station) => s.name.replace(/ \([^)]*\)/, ""); // "Margit híd (tranvía 4/6)" -> "Margit híd"
const at = (s: Station): LatLng => [s.lat, s.lng];

// De cada estación a cada otra, con hasta dos combinaciones.
function build(city: CityId): Network {
  const stations = net.stations[city];
  const n = stations.length;
  const direct = stations.map((a, i) =>
    stations.map((b, j): Path | null => {
      if (i === j) return null;
      let best: Path | null = null;
      for (const line of a.lines) {
        if (!b.lines.includes(line) || !sameBranch(city, line, a.id, b.id)) continue;
        const p = paceOf(city, line);
        const minutes = p.wait + 1 + distance(at(a), at(b)) / p.speed;
        if (!best || minutes < best.minutes) best = { minutes, legs: [{ line, from: i, to: j }] };
      }
      return best;
    }),
  );
  // Sumar un tramo más: se baja en k y combina.
  const extend = (paths: (Path | null)[][]) =>
    paths.map((row, i) =>
      row.map((now, j) => {
        let best = now;
        for (let k = 0; k < n && i !== j; k++) {
          const first = paths[i][k];
          const last = direct[k][j];
          if (!first || !last || k === j || first.legs[first.legs.length - 1].line === last.legs[0].line) continue;
          const minutes = first.minutes + last.minutes + CHANGE - paceOf(city, last.legs[0].line).wait * 0.5;
          if (!best || minutes < best.minutes) best = { minutes, legs: [...first.legs, ...last.legs] };
        }
        return best;
      }),
    );
  return { city, stations, lines: net.lines[city], paths: extend(extend(direct)) };
}

const networks = new Map<CityId, Network>();
// La red de la ciudad donde está ese lugar (la de la estación más cercana).
function networkAt(p: LatLng): Network | null {
  let city: CityId | null = null;
  let near = 60000;
  for (const [id, list] of Object.entries(net.stations) as [CityId, Station[]][])
    for (const s of list) {
      const d = distance(p, at(s));
      if (d < near) [near, city] = [d, id];
    }
  if (!city) return null;
  if (!networks.has(city)) networks.set(city, build(city));
  return networks.get(city)!;
}

const onFoot = (meters: number) => (meters * STREET) / PACE;
// El bus sirve donde no hay una estación a mano. En el centro van lento.
const byBus = (meters: number) => 15 + (meters * 1.4) / 190;
const RAIL_FIRST = 6; // si tardan parecido, mejor el subte: se sabe qué línea tomar
// Taxi o Uber de día, sin contar la espera.
const byCar = (meters: number) => (meters * 1.4) / (meters > 6000 ? 400 : 350);

function byTransit(a: LatLng, b: LatLng): { minutes: number; rides: Ride[] } {
  const meters = distance(a, b);
  const bus = { minutes: byBus(meters), rides: [] as Ride[] };
  let best = { minutes: bus.minutes + RAIL_FIRST, rides: [] as Ride[] };
  const nw = networkAt(a);
  if (!nw) return bus;
  const near = (p: LatLng) =>
    nw.stations
      .map((s, i) => ({ i, d: distance(p, at(s)) }))
      .filter((x) => x.d <= TO_STATION)
      .sort((x, y) => x.d - y.d)
      .slice(0, 8);
  const to = near(b);
  for (const x of near(a))
    for (const y of to) {
      const path = nw.paths[x.i][y.i];
      if (!path) continue;
      const minutes = onFoot(x.d) + ENTER + path.minutes + LEAVE + onFoot(y.d);
      if (minutes >= best.minutes) continue;
      best = {
        minutes,
        rides: path.legs.map((l) => {
          const line = nw.lines[l.line];
          return { line: line?.name ?? l.line, color: line?.color ?? "#888888", ...(line?.dark ? { dark: true } : {}), from: stop(nw.stations[l.from]), to: stop(nw.stations[l.to]) };
        }),
      };
    }
  return best.rides.length ? best : bus;
}

function compute(a: LatLng, b: LatLng): Travel {
  const meters = distance(a, b);
  const walk = Math.round(onFoot(meters));
  if (meters > FAR) return { minutes: Math.round(20 + meters / 1000), mode: "tren", meters };
  const car = Math.max(2, Math.round(byCar(meters)));
  if (walk <= 10) return { minutes: walk, mode: "caminando", meters, walk, transit: null, car };
  const t = byTransit(a, b);
  const transit = Math.round(t.minutes);
  // Caminando si es cerca, o si el transporte no gana casi nada.
  if (walk <= transit + (walk <= WALKABLE ? 8 : walk <= 30 ? 3 : 0)) return { minutes: walk, mode: "caminando", meters, walk, transit: transit < walk ? transit : null, car };
  return { minutes: transit, mode: "transporte", meters, walk, transit, car, rides: t.rides };
}

// Se consulta miles de veces por los mismos lugares al armar el plan.
const cache = new Map<string, Travel>();
export function rawTravel(a: LatLng, b: LatLng): Travel {
  const key = `${a[0]},${a[1]};${b[0]},${b[1]}`;
  let t = cache.get(key);
  if (!t) {
    if (cache.size > 50000) cache.clear();
    cache.set(key, (t = compute(a, b)));
  }
  return t;
}

export const MIN_TRAVEL = 10; // caminar hasta 10 minutos no se muestra ni se cuenta como traslado

export function travel(a: LatLng, b: LatLng): Travel {
  const t = rawTravel(a, b);
  return t.minutes <= MIN_TRAVEL ? { ...t, minutes: 0 } : t;
}

export const MODE_ICON: Record<Travel["mode"], string> = { caminando: "🚶", transporte: "🚇", tren: "🚆" };

// "Central hasta Bond Street y Jubilee hasta St John's Wood". Sin líneas cargadas, en bus.
export function routeLabel(t: Travel): string | null {
  if (t.mode !== "transporte") return null;
  if (!t.rides?.length) return "en bus";
  return t.rides.map((r, i) => `${/^\d+$/.test(r.line) ? `línea ${r.line}` : r.line}${i === 0 ? ` desde ${r.from}` : ""} hasta ${r.to}`).join(", después ");
}

const CAR_WORTH = 15; // desde cuántos minutos de ahorro vale la pena nombrar el auto
// Cuánto se gana yendo en taxi o Uber, si vale la pena (contando unos minutos para que llegue).
export function carSaves(t: Travel): number {
  if (t.car == null || t.mode === "tren") return 0;
  const saved = t.minutes - (t.car + 4);
  return saved >= CAR_WORTH ? saved : 0;
}
