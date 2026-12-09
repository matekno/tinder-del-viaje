// El viaje como calendario: una barra por cada lugar donde se quedan, con quiénes, y los traslados entre barras.
// Las posiciones van en días desde el domingo de la primera semana, con la hora como fracción (13,5 = día 13 al mediodía).
import { memberJourney, nextDate, type DayEvent, type Journey, type Leg, type Night, type Stay } from "./journey";

const HOME = "Buenos Aires";
const NOON = 12 * 60;

// Un color por lugar. ink es el color del texto encima.
export const PLACES: Record<string, { color: string; ink: string; flag: string; code: string }> = {
  Israel: { color: "#2f6fed", ink: "#fff", flag: "🇮🇱", code: "ISR" },
  Madrid: { color: "#f5a524", ink: "#1c1304", flag: "🇪🇸", code: "MAD" },
  Londres: { color: "#d93d42", ink: "#fff", flag: "🇬🇧", code: "LON" },
  Edimburgo: { color: "#2f8a43", ink: "#fff", flag: "🏴", code: "EDI" },
  Liverpool: { color: "#8e4ec6", ink: "#fff", flag: "🇬🇧", code: "LIV" },
  París: { color: "#0d8a7b", ink: "#fff", flag: "🇫🇷", code: "PAR" },
  Berlín: { color: "#e7e5e4", ink: "#1c1917", flag: "🇩🇪", code: "BER" },
  Praga: { color: "#c2298a", ink: "#fff", flag: "🇨🇿", code: "PRA" },
  Budapest: { color: "#7ce2fe", ink: "#06262e", flag: "🇭🇺", code: "BUD" },
};
export const placeStyle = (place: string) => PLACES[place] ?? { color: "#525866", ink: "#fff", flag: "📍", code: place.slice(0, 3).toUpperCase() };

export type CalBar = {
  id: string;
  place: string;
  stay: Stay | null; // null: están ahí pero no hay alojamiento cargado, o es una pasada de horas
  who: string[];
  start: number;
  end: number;
  nights: number;
  pending: boolean; // falta el alojamiento o no se sabe cómo siguen
  lane: number;
};
// links: dónde el traslado se desprende de (o se suma a) una barra que está en otra fila.
export type CalLeg = { leg: Leg; start: number; end: number; lane: number; approx: boolean; links: { x: number; lane: number }[] };
export type Calendar = { first: string; weeks: number; from: string; to: string; bars: CalBar[]; legs: CalLeg[]; places: string[] };

export type DayGroup = { who: string[]; events: DayEvent[]; night: Night | null };

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
const utc = (date: string) => Date.parse(`${date}T12:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 86400000);
export function addDays(date: string, n: number) {
  return new Date(utc(date) + n * 86400000).toISOString().slice(0, 10);
}

export type Day = { events: DayEvent[]; night: Night | null };
// Lo que hace cada persona cada día del viaje: persona -> fecha -> día.
export type TripDays = Map<string, Map<string, Day>>;
type Anchor = Extract<DayEvent, { kind: "sale" | "llega" | "entrada" | "salida" }>;
const isAnchor = (e: DayEvent): e is Anchor => e.kind === "sale" || e.kind === "llega" || e.kind === "entrada" || e.kind === "salida";

function memberDays(journey: Journey, member: string) {
  const days = new Map<string, Day>();
  for (const b of memberJourney(journey, member).blocks) {
    if (b.kind === "dia") days.set(b.date, { events: b.events, night: b.night });
    else for (let d = b.from; d <= b.to; d = nextDate(d)) days.set(d, { events: [], night: b.night });
  }
  return days;
}

export function tripDays(journey: Journey, members: string[]): TripDays {
  return new Map(members.map((m) => [m, memberDays(journey, m)]));
}

// La hora de cada cosa del día en minutos. Lo que no tiene hora se reparte entre lo anterior y lo siguiente que sí la tienen.
function clock(events: DayEvent[]): { at: (number | null)[]; guessed: boolean[] } {
  const real = (e: DayEvent) => (isAnchor(e) && e.time && !(e.kind === "salida" && e.early) ? toMin(e.time) : null);
  const at = events.map(real);
  const guessed = events.map(() => false);
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (at[i] !== null || !isAnchor(e) || (e.kind !== "sale" && e.kind !== "llega")) continue;
    let j = i;
    while (j < events.length && at[j] === null) j++;
    const run = events.slice(i, j).map((x, k) => ({ x, k: i + k })).filter(({ x }) => x.kind === "sale" || x.kind === "llega");
    const lo = at.slice(0, i).reverse().find((v): v is number => v !== null) ?? 8 * 60;
    const hi = Math.max(lo + 60, at[j] ?? 20 * 60);
    run.forEach(({ k }, n) => {
      at[k] = Math.round(lo + ((hi - lo) * (n + 1)) / (run.length + 1));
      guessed[k] = true;
    });
  }
  return { at, guessed };
}

type Raw = { member: string; key: string; place: string; stay: Stay | null; pending: boolean; startDate: string; start: number; endDate: string; end: number; nights: number };

// Los tramos de una persona: dónde está, desde cuándo y hasta cuándo.
function memberBars(days: Map<string, Day>, member: string): Raw[] {
  const dates = [...days.keys()].sort();
  const out: Raw[] = [];
  const keyOf = (n: Night | null) => (n?.kind === "alojamiento" ? n.stay.id : n?.kind === "falta" && n.place ? `falta:${n.place}` : null);
  const placeOf = (n: Night) => (n.kind === "alojamiento" ? n.stay.place : n.kind === "falta" ? n.place! : "");
  // La hora del cambio de alojamiento sin moverse de ciudad: el check-out, o si no el check-in.
  const moving = (date: string, place: string) => {
    const ev = days.get(date)?.events ?? [];
    const out = ev.find((e) => e.kind === "salida" && !e.early && e.place === place);
    const into = ev.find((e) => e.kind === "entrada" && e.place === place);
    return toMin((out && isAnchor(out) && out.time) || (into && isAnchor(into) && into.time) || "12:00");
  };

  type Run = { key: string; place: string; stay: Stay | null; first: string; last: string };
  const runs: Run[] = [];
  let run: Run | null = null;
  for (const date of dates) {
    const n = days.get(date)!.night;
    const key = keyOf(n);
    if (run && key === run.key) {
      run.last = date;
      continue;
    }
    run = key ? { key, place: placeOf(n!), stay: n!.kind === "alojamiento" ? n!.stay : null, first: date, last: date } : null;
    if (run) runs.push(run);
  }

  runs.forEach((r, i) => {
    const prev = runs[i - 1];
    const next = runs[i + 1];
    const endDate = nextDate(r.last);
    const first = days.get(r.first)!;
    const c1 = clock(first.events);
    const arrive = first.events.map((e, k) => ({ e, k })).filter(({ e }) => e.kind === "llega" && e.place === r.place).pop();
    let start: number;
    if (arrive) start = c1.at[arrive.k] ?? NOON;
    else if (prev && prev.place === r.place && nextDate(prev.last) === r.first) start = moving(r.first, r.place);
    else {
      const into = first.events.find((e) => e.kind === "entrada" && e.place === r.place);
      start = into && isAnchor(into) && into.time ? toMin(into.time) : NOON;
    }
    const last = days.get(endDate);
    const c2 = clock(last?.events ?? []);
    const leave = (last?.events ?? []).findIndex((e) => e.kind === "sale" && e.place === r.place);
    let end: number;
    if (leave >= 0) end = c2.at[leave] ?? NOON;
    else if (next && next.place === r.place && next.first === endDate) end = moving(endDate, r.place);
    else {
      const other = (last?.events ?? []).findIndex((e) => isAnchor(e) && e.place !== r.place);
      const out = (last?.events ?? []).find((e) => e.kind === "salida" && !e.early && e.place === r.place);
      end = other >= 0 ? (c2.at[other] ?? NOON) : out && isAnchor(out) && out.time ? toMin(out.time) : NOON;
    }
    const nights = daysBetween(r.first, r.last) + 1;
    out.push({ member, key: r.stay ? r.key : `${r.key}:${r.first}:${r.last}`, place: r.place, stay: r.stay, pending: !r.stay, startDate: r.first, start, endDate, end, nights });
  });

  // Pasadas de unas horas (una escala) y llegadas a un lugar del que no se sabe cómo siguen.
  for (const date of dates) {
    const day = days.get(date)!;
    const c = clock(day.events);
    day.events.forEach((e, k) => {
      if (e.kind !== "llega" || e.place === HOME) return;
      if (day.night && placeOf(day.night) === e.place) return;
      const leave = day.events.findIndex((x, j) => j > k && x.kind === "sale" && x.place === e.place);
      if (leave >= 0) out.push({ member, key: `paso:${e.place}:${date}:${e.leg.id}`, place: e.place, stay: null, pending: false, startDate: date, start: c.at[k] ?? NOON, endDate: date, end: c.at[leave] ?? NOON, nights: 0 });
      else if (!day.night) out.push({ member, key: `falta:${e.place}:${date}:fin`, place: e.place, stay: null, pending: true, startDate: date, start: c.at[k] ?? NOON, endDate: nextDate(date), end: 24 * 60, nights: 0 });
    });
  }
  return out;
}

// El valor que comparte la mayoría (si empatan, el primero según "pick").
function majority(values: number[], pick: (a: number, b: number) => number) {
  const count = new Map<number, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || pick(a[0], b[0]))[0][0];
}

export function buildCalendar(journey: Journey, all: TripDays): Calendar {
  const members = [...all.keys()];
  const dates = [...all.values()].flatMap((d) => [...d.keys()]).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const first = addDays(from, -new Date(utc(from)).getUTCDay());
  const weeks = Math.ceil((daysBetween(first, to) + 1) / 7);
  const pos = (date: string, min: number) => daysBetween(first, date) + min / 1440;

  // Barras: se juntan los que comparten alojamiento (o el mismo tramo sin alojamiento).
  const groups = new Map<string, Raw[]>();
  for (const m of members) for (const r of memberBars(all.get(m)!, m)) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
  const bars: CalBar[] = [...groups.entries()].map(([id, list]) => ({
    id,
    place: list[0].place,
    stay: list[0].stay,
    who: members.filter((m) => list.some((r) => r.member === m)),
    start: majority(list.map((r) => pos(r.startDate, r.start)), (a, b) => a - b),
    end: majority(list.map((r) => pos(r.endDate, r.end)), (a, b) => b - a),
    nights: list[0].nights,
    pending: list[0].pending,
    lane: 0,
  }));
  for (const b of bars) b.end = Math.max(b.end, b.start + 0.04);

  // Filas: cada barra sigue en la fila en la que venía su gente; si está ocupada, baja a la primera libre.
  const EPS = 0.03;
  bars.sort((a, b) => a.start - b.start || b.who.length - a.who.length);
  const laneEnd: number[] = [];
  const placed: CalBar[] = [];
  for (const b of bars) {
    const votes = new Map<number, number>();
    for (const m of b.who) {
      const last = placed.filter((x) => x.who.includes(m) && x.start <= b.start).sort((x, y) => y.end - x.end)[0];
      if (last) votes.set(last.lane, (votes.get(last.lane) ?? 0) + 1);
    }
    const free = (l: number) => (laneEnd[l] ?? -Infinity) <= b.start + EPS;
    let lane = [...votes].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0]?.[0] ?? 0;
    while (!free(lane)) lane++;
    b.lane = lane;
    laneEnd[lane] = b.end;
    placed.push(b);
  }

  // Traslados: van en la fila del grupo más chico entre el que sale y el que llega (el que se separa o se suma).
  const legs: CalLeg[] = [];
  for (const leg of journey.legs) {
    const who = leg.who.filter((m) => members.includes(m));
    if (!who.length || !(leg.depart.date || leg.arrive.date)) continue;
    const dDate = leg.depart.date ?? leg.arrive.date!;
    const aDate = leg.arrive.date ?? leg.depart.date!;
    const find = (date: string, kind: "sale" | "llega") => {
      const ev = all.get(who[0])!.get(date)?.events ?? [];
      const c = clock(ev);
      const k = ev.findIndex((e) => e.kind === kind && e.leg.id === leg.id);
      return { min: k >= 0 ? (c.at[k] ?? NOON) : NOON, guessed: k < 0 || c.guessed[k] };
    };
    const d = find(dDate, "sale");
    const a = find(aDate, "llega");
    const start = pos(dDate, d.min);
    const end = Math.max(start, pos(aDate, a.min));
    const mine = (b: CalBar) => b.who.some((m) => who.includes(m));
    const origins = bars.filter((b) => mine(b) && b.place === leg.from && Math.abs(b.end - start) <= 0.75).sort((x, y) => y.end - x.end);
    const dests = bars.filter((b) => mine(b) && b.place === leg.to && Math.abs(b.start - end) <= 0.75).sort((x, y) => x.start - y.start);
    const [origin, dest] = [origins[0], dests[0]];
    const before = bars.filter((b) => mine(b) && b.start <= start).sort((x, y) => y.end - x.end)[0];
    const lane = origin && dest ? (origin.who.length < dest.who.length ? origin.lane : dest.lane) : (dest ?? origin ?? before)?.lane ?? 0;
    const links = [...origins.map((b) => ({ x: start, lane: b.lane })), ...dests.map((b) => ({ x: end, lane: b.lane }))].filter((l) => l.lane !== lane);
    legs.push({ leg, start, end, lane, approx: d.guessed || a.guessed, links });
  }

  const places = [...new Set([...bars].sort((a, b) => a.start - b.start).map((b) => b.place))];
  return { first, weeks, from, to, bars, legs, places };
}

// Qué hace cada uno un día, juntando a los que hacen exactamente lo mismo.
export function dayGroups(all: TripDays, date: string): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const [m, days] of all) {
    const day = days.get(date);
    if (!day) continue;
    const sig = JSON.stringify([
      day.events.map((e) => [e.kind, "leg" in e ? e.leg.id : "stay" in e ? e.stay.id : e.text]),
      day.night?.kind === "alojamiento" ? day.night.stay.id : day.night?.kind === "viaje" ? day.night.leg.id : (day.night?.place ?? null),
      day.night?.kind ?? null,
    ]);
    if (!groups.has(sig)) groups.set(sig, { who: [], events: day.events, night: day.night });
    groups.get(sig)!.who.push(m);
  }
  return [...groups.values()].sort((a, b) => b.who.length - a.who.length);
}

// Los días en que a alguien le falta un dato (dónde duerme, un traslado, una hora).
export function alertDates(all: TripDays): Set<string> {
  const out = new Set<string>();
  for (const days of all.values())
    for (const [date, day] of days) {
      const missing = day.night?.kind === "falta" || day.events.some((e) => e.kind === "falta" || (e.kind === "sale" && !e.time));
      if (missing) out.add(date);
    }
  return out;
}
