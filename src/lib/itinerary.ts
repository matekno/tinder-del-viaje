// Arma el itinerario día por día con lo que tuvo quórum, respetando horarios, días de apertura y distancias.
// Es determinístico: con los mismos votos y la misma mesa sale siempre lo mismo.
import { distance } from "./geo";
import { effective } from "./results";
import type { PlanNote } from "./notes";
import { rawTravel, travel, type Travel } from "./travel";
import type { CardResult, City, CityDay, Decision, Hours, Results, Weekday } from "./types";
import { daysEs, joinEs, minutesLabel } from "./ui";

export const DAY_START = 9 * 60;
export const DAY_END = 19 * 60;
export const LEAVE = 8 * 60 + 30; // lo más temprano que se sale del alojamiento: si el viaje es largo, lo primero arranca después de las 9
const LUNCH_MIN = 60;
const LUNCH_FROM = 12 * 60 + 30;
const LUNCH_LATEST = 14 * 60;
const AIR = 10; // entre una cosa y la siguiente siempre queda un rato para moverse y juntarse, aunque estén al lado
const GRID = 15; // todo arranca en punto, y cuarto, y media o menos cuarto
// Los traslados son estimados: si se pasa por menos de 5 minutos, vale el cuarto de hora anterior.
export const SLACK = 4;
export const grid = (m: number) => Math.ceil((m - SLACK) / GRID) * GRID;
const LUNCH_TOO_LATE = 15 * 60 + 30; // después de esta hora ya no se agenda un almuerzo

// ¿Ese día se almuerza dentro del plan? Si a la hora de comer están libres, aunque recién lleguen.
export const eatsLunch = (from: number, to: number) => from <= LUNCH_LATEST && to >= Math.max(from, LUNCH_FROM - 30) + LUNCH_MIN + 30;
const FAR = 15000; // más lejos que esto desde el alojamiento es excursión: todo lo de esa zona va el mismo día
const NIGHT_LATEST = 22 * 60 + 30; // un plan de noche no arranca más tarde que esto (salvo que tenga su hora)
const FULL_DAY_MAX = 12 * 60;
const ABSENT_KM = 6; // cada persona que lo votó y ese día no está pesa como 6 km de desvío
const MIN_STAY = 120; // con menos de dos horas en común con el grupo, ese día no se cuenta a esa persona

export type Visit = {
  kind: "visita";
  r: CardResult;
  variant: string | null;
  variantLabel: string | null;
  start: number;
  end: number;
  travel: Travel | null;
  lunch?: boolean; // un mercado al mediodía cuenta como almuerzo
  fullDay?: boolean;
  personal?: string[]; // en el itinerario de una persona: plan de subgrupo (no tuvo quórum), con quiénes más va
  joined?: boolean; // plan de subgrupo que no votó: se suma para no quedarse sin nada mientras tanto
  mine?: string; // en el itinerario de una persona: la opción que eligió, si no es la del grupo
  notes?: PlanNote[]; // lo que anotaron: la del bloque del borrador y la de la carta (no las arma el algoritmo)
};
export type Lunch = { kind: "almuerzo"; start: number; end: number; near: string | null; notes?: PlanNote[] };
export type Entry = Visit | Lunch;

export type ItineraryDay = {
  day: CityDay;
  start: number;
  end: number;
  entries: Entry[];
  night: Visit | null;
  freeMinutes: number;
  away?: boolean; // en el itinerario de una persona: ese día no está para el plan del grupo
  splits?: Split[]; // en el general: los ratos en que el grupo se separa y qué hace cada uno
};

// Un rato en que el grupo se divide: los planes que van a la vez y quiénes no tienen ninguno.
export type Split = { start: number; end: number; plans: { v: Visit; who: string[]; night: boolean }[]; free: string[] };

export type Itinerary = {
  person: string | null;
  source: "mesa" | "votos";
  days: ItineraryDay[];
  leftovers: { r: CardResult; reason: string }[];
  mineLeftovers: { r: CardResult; reason: string }[]; // en el de cada uno: lo suyo que no entró
  cost: number;
  core: number;
  coreScheduled: number;
  extras: number;
};

export type Item = {
  r: CardResult;
  core: boolean;
  variant: string | null;
  variantLabel: string | null;
  minutes: number;
  pos: [number, number];
  night: boolean;
  fullDay: boolean;
  closed: Weekday[];
  only: Weekday[];
  coveredBy: string | null;
  cost: number;
  pinned?: boolean; // es la excursión del día: si algo no entra, que sea otra cosa
  hours: Hours | null; // el de la opción elegida, o el de la carta
  outdoor: boolean;
};

export const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const v = h * 60 + (m || 0);
  return v === 0 ? 24 * 60 : v;
};

export function fmt(min: number) {
  const h = Math.floor(min / 60) % 24;
  const m = Math.round(min % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// Se consultan miles de veces por día: se calculan una sola vez.
const windows = new WeakMap<CityDay, [number, number]>();
function window(day: CityDay): [number, number] {
  let w = windows.get(day);
  if (!w) windows.set(day, (w = windowOf(day)));
  return w;
}

function windowOf(day: CityDay): [number, number] {
  if (day.from || day.to) return [day.from ? toMin(day.from) : DAY_START, day.to ? toMin(day.to) : DAY_END];
  const hours = Math.min(day.hours, 10);
  if (day.kind === "llegada") return [Math.max(DAY_START, Math.round((DAY_END - hours * 60) / 30) * 30), DAY_END];
  if (day.kind === "salida") return [DAY_START, Math.min(DAY_END, DAY_START + hours * 60)];
  return [DAY_START, DAY_END];
}

// Después de las 19 (hasta las 22) se puede seguir con lo que no tiene horario (plazas, monumentos por fuera, miradores,
// barrios) y con los lugares cerrados que abren hasta tarde (tiendas como Harrods), mientras estén abiertos.
// No aplica a los días con hora de fin fija, sin noche o de salida, ni a parques, excursiones o cosas de mañana.
const LATE_END = 22 * 60;
const LATE_CATEGORIES = ["monumento", "foto", "paseo", "barrio", "mirador"];

function lateEnd(day: CityDay): number | null {
  if (day.people) {
    // Días que salen del viaje real: si esa tarde o esa noche hay un traslado, el día termina a su hora.
    return day.limit || day.no_night || window(day)[1] < DAY_END ? null : LATE_END;
  }
  if (day.to || day.no_night || day.kind === "salida") return null;
  return LATE_END;
}

function canGoLate(it: Item) {
  const c = it.r.card;
  if (c.slots.length || c.time_pref === "manana" || c.category === "parque" || c.category === "excursion") return false;
  return it.hours ? true : LATE_CATEGORIES.includes(c.category);
}

// ¿Puede usar el rato de después de las 19 algún día? (para repartir las cosas entre los días)
function opensLate(it: Item) {
  if (!canGoLate(it)) return false;
  return !it.hours || toMin(it.hours.default[1]) > DAY_END;
}

// Al probar órdenes y días se consulta miles de veces lo mismo: se recuerda por carta y por par de lugares.
const openings = new WeakMap<Item, Partial<Record<Weekday, [number, number] | null>>>();
function openingOf(it: Item, wd: Weekday): [number, number] | null {
  let byDay = openings.get(it);
  if (!byDay) openings.set(it, (byDay = {}));
  if (!(wd in byDay)) byDay[wd] = opening(it, wd);
  return byDay[wd]!;
}
const hops = new WeakMap<[number, number], WeakMap<[number, number], Travel>>();
function hopOf(a: [number, number], b: [number, number]): Travel {
  let from = hops.get(a);
  if (!from) hops.set(a, (from = new WeakMap()));
  let t = from.get(b);
  if (!t) from.set(b, (t = travel(a, b)));
  return t;
}

export function opening(it: Item, wd: Weekday): [number, number] | null {
  if (it.closed.includes(wd)) return null;
  if (it.only.length && !it.only.includes(wd)) return null;
  const h = it.hours;
  if (!h) return [0, 24 * 60];
  const span = h[wd] ?? h.default;
  return [toMin(span[0]), toMin(span[1])];
}

// Si tiene horarios fijos (un show, un cambio de guardia), el turno de ese día.
export function slotFor(it: Item, wd: Weekday): number | null | undefined {
  const slots = it.r.card.slots;
  if (!slots.length) return undefined;
  const s = slots.find((x) => x.days.includes(wd));
  return s ? toMin(s.start) : null;
}

function canDo(it: Item, wd: Weekday) {
  return opening(it, wd) !== null && slotFor(it, wd) !== null;
}

// Cuántos de los que lo votaron no están ese día (un imperdible pesa doble).
function absent(day: CityDay, r: CardResult, night = false) {
  if (!day.people) return 0;
  const here = (m: string) => (night ? !!day.people![m]?.night : (day.present ?? []).includes(m));
  return r.likers.filter((m) => !here(m)).length + r.musts.filter((m) => !here(m)).length;
}

// Una excursión de día entero: de qué hora a qué hora, o null si ese día no se puede.
// La duración de la carta ya incluye ir y volver, así que no se le suma el traslado.
function fullDaySpan(day: CityDay, it: Item): [number, number] | null {
  const [from, to] = window(day);
  if (day.kind === "llegada" || from > DAY_START + 30) return null;
  const end = from + Math.min(it.minutes, FULL_DAY_MAX);
  const deadline = day.limit ? toMin(day.limit) : day.kind === "completo" ? from + FULL_DAY_MAX : to;
  return end <= deadline ? [from, end] : null;
}

// Entre lo último del día y lo de la noche queda al menos media hora (o lo que se tarde en llegar, si es más).
const NIGHT_GAP = 30;

// A qué hora arranca lo de la noche: a su hora si la tiene (un partido a las 19:15), y si no desde las 20 (o cuando abra).
function nightStart(it: Item, day: CityDay) {
  return slotFor(it, day.weekday) ?? Math.max(DAY_END + 60, opening(it, day.weekday)?.[0] ?? 0);
}

// Lo de esa noche, visto desde el paseo del día: a qué hora arranca, dónde es y si esa hora es fija.
type NightPlan = { at: number; pos: [number, number]; fixed: boolean };
const nightPlan = (it: Item | null, day: CityDay): NightPlan | null =>
  it ? { at: nightStart(it, day), pos: it.pos, fixed: slotFor(it, day.weekday) != null } : null;

const lastStop = (entries: Entry[]): [number, number] | null => {
  const v = [...entries].reverse().find((e): e is Visit => e.kind === "visita");
  return v ? [v.r.card.lat, v.r.card.lng] : null;
};
// Lo de la noche tiene hora ese día (un partido, un show con turno): no se corre.
const fixedNight = (v: Visit, wd: Weekday) => v.r.card.slots.some((s) => s.days.includes(wd));
// Cuánto hay que dejar entre lo último del día (en `from`) y lo de la noche (en `to`).
const nightGap = (from: [number, number] | null, to: [number, number]) => Math.max(NIGHT_GAP, from ? travel(from, to).minutes : 0);
// Cuándo puede arrancar lo de la noche después de lo que haya ese día: nunca antes de su hora.
// Con hora fija no se redondea: o se llega o no.
const nightAfter = (it: Item, day: CityDay, entries: Entry[]) => {
  const ready = entries.reduce((m, e) => Math.max(m, e.end), 0) + nightGap(lastStop(entries), it.pos);
  const slot = slotFor(it, day.weekday);
  return slot != null ? Math.max(slot, ready) : Math.max(nightStart(it, day), grid(ready));
};

// El plan de noche tiene que terminar a tiempo para volver al alojamiento antes de la hora de irse (con media hora de gracia).
// La vuelta cuenta: una noche en otra ciudad el día que sale el bus no llega.
const nightBack = (it: Item, day: CityDay, base: [number, number]) => travel(it.pos, homeOf(day, base)).minutes;
function nightFits(it: Item, day: CityDay, base: [number, number], start = nightStart(it, day)) {
  return !day.no_night && (!day.limit || start + it.minutes + nightBack(it, day, base) <= toMin(day.limit) + 30);
}

export function toItem(r: CardResult, core: boolean, variant: string | null): Item {
  const e = effective(r.card, variant);
  const v = r.card.variants?.find((x) => x.id === variant);
  return {
    r,
    core,
    variant,
    variantLabel: e.label,
    minutes: e.duration.minutes,
    pos: [r.card.lat, r.card.lng],
    night: r.card.time_pref === "noche",
    fullDay: e.duration.class === "dia",
    closed: [...r.card.closed_days, ...(v?.closed_days ?? [])],
    only: v?.only_days?.length ? v.only_days : r.card.only_days,
    coveredBy: v?.covered_by ?? null,
    outdoor: v?.outdoor ?? r.card.outdoor,
    // Lo que tiene hora fija (un partido, un show) entra sí o sí.
    pinned: r.card.slots.length > 0 || undefined,
    // Una opción gratis al aire libre (verlo de afuera, cruzar el puente) se puede hacer a cualquier hora.
    hours: v && v.hours !== undefined ? v.hours : v?.outdoor && !v.price.amount ? null : r.card.hours,
    cost: e.price.amount ?? 0,
  };
}

function notOpen(it: Item) {
  if (it.only.length) return `Solo abre los ${daysEs(it.only)} y no hay ninguno de esos días.`;
  if (it.closed.length) return `Cierra los ${daysEs(it.closed)}, justo los días que están ahí.`;
  if (it.r.card.slots.length) return "Sus horarios fijos no caen en esos días.";
  return "No abre ninguno de los días que están ahí.";
}

function noRoom(it: Item) {
  return `Necesita ${minutesLabel(it.minutes)} más el traslado y los días ya están llenos con cosas más votadas (o no queda un hueco así mientras está abierto).`;
}

// Desde qué hora se puede salir del alojamiento un día que arranca a esa hora.
const leaveTime = (from: number) => (from <= DAY_START ? LEAVE : from);

const ZONE_M = 1200; // hasta esta distancia se cuenta como la misma zona
const HEAT = 300; // cuánto se acepta empeorar al principio de la búsqueda
const EXPLORE = 1500; // cuántos repartos entre días se prueban al final
const TRIES = 8; // cuántas búsquedas se hacen, cada una con otros números al azar (y cada una de dos formas, ver assemble)
const INTRO_LATE = 20; // cuánto pesa cada minuto que el walking tour arranca después de las 11
const COMEBACK = 45; // cuánto pesa volver a una zona de la que ya se fueron

// Cuánto pesa que algo quede afuera. Lo que votaron todos vale más que dos o tres cosas con lo justo.
const weight = (x: Item) =>
  (x.pinned ? 50000 : x.core ? 10000 : 3000) + (x.core && x.r.category === "total" ? 20000 : 0) + Math.max(0, x.r.score) * 150 + x.r.musts.length * 400;

type Sim = { entries: Entry[]; dropped: Item[]; end: number; pos: [number, number] };

// Agenda un día en un orden dado: cada cosa a la hora más temprana en que se puede, con el almuerzo en el medio.
// night: si esa noche hay un plan, lo que se estira después de la hora de fin termina media hora antes; y si ese plan
// tiene hora fija (un partido), todo lo del día termina con tiempo para llegar hasta ahí.
// bound: si ya se pasó de ese costo no puede ser el mejor orden, y se corta ahí (null).
function runOrder(order: Item[], day: CityDay, base: [number, number], sunset: number, night: NightPlan | null = null, bound = Infinity, ending = true): (Sim & { cost: number }) | null {
  const [from, to] = window(day);
  const late = lateEnd(day) === null ? null : Math.min(lateEnd(day)!, Math.max(to, night ? night.at - NIGHT_GAP : Infinity));
  const wd = day.weekday;
  let now = from;
  let pos = base;
  // Un día común salen a tiempo para estar en el primer lugar a la hora de inicio, pero nunca antes de las 8:30.
  // El día que llegan, recién a la hora de inicio están instalados y salen a pasear.
  let visited = day.kind === "llegada";
  let lunchDone = !eatsLunch(from, to);
  const entries: Entry[] = [];
  const dropped: Item[] = [];
  let lastName: string | null = null;
  let cost = 0;
  const seen: [number, number][] = [];
  // Después de una visita hay que moverse y juntarse; al empezar el día o al terminar de comer, no.
  let air = 0;

  const lunchNow = () => {
    const s = grid(Math.max(now, LUNCH_FROM - 30));
    entries.push({ kind: "almuerzo", start: s, end: s + LUNCH_MIN, near: lastName });
    now = s + LUNCH_MIN;
    lunchDone = true;
    air = 0;
  };
  const place = (it: Item) => {
    const open = openingOf(it, wd);
    if (!open) return null;
    const t = hopOf(pos, it.pos);
    const arrive = visited ? now + Math.max(t.minutes, air) : Math.max(now, leaveTime(from) + t.minutes);
    const slot = slotFor(it, wd);
    if (slot !== undefined && slot !== null && arrive > slot) return null;
    let start = slot ?? grid(Math.max(arrive, open[0]));
    if (it.r.card.time_pref === "atardecer") start = Math.max(start, Math.floor(Math.min(sunset - it.minutes, open[1] - it.minutes, to - it.minutes) / GRID) * GRID);
    const end = start + it.minutes;
    // Los parques, con luz: hasta media hora después del atardecer.
    const limit = it.r.card.category === "parque" ? Math.min(to, sunset + 30) : late && canGoLate(it) ? late : to;
    if (end > Math.min(open[1], limit)) return null;
    if (night?.fixed && end + Math.max(hopOf(it.pos, night.pos).minutes, NIGHT_GAP) > night.at) return null;
    return { t, arrive, start, end, open };
  };

  // Si se hizo tarde para almorzar, ese día queda sin almuerzo en el plan (y pesa en contra de ese orden).
  const lunchCheck = () => {
    if (lunchDone || now < LUNCH_FROM) return;
    if (now <= LUNCH_TOO_LATE) return lunchNow();
    lunchDone = true;
    cost += 120;
  };
  // Si algo tiene que quedar afuera, que sea lo menos votado.
  // Lo que tiene hora fija ese día (un partido, un show) no se puede pasar a otro: pesa mucho más.
  const drop = (x: Item) => {
    dropped.push(x);
    cost += weight(x) + (slotFor(x, wd) != null ? 25000 : 0);
  };
  for (const it of order) {
    if (cost >= bound) return null;
    lunchCheck();
    let p = place(it);
    if (!p) {
      drop(it);
      continue;
    }
    let asLunch = false;
    if (!lunchDone && p.end > LUNCH_FROM) {
      const long = it.minutes >= 240;
      if (p.start <= LUNCH_LATEST + (it.r.card.category === "mercado" ? 30 : -1) && (it.r.card.category === "mercado" || (long && p.start <= LUNCH_FROM && p.end >= LUNCH_LATEST))) asLunch = true;
      else if (p.end > LUNCH_LATEST + 30) {
        // Se cruzaría el almuerzo: se come antes (si ya es hora, o si igual hay que esperar a que empiece) o queda para tarde.
        const wait = p.start - grid(Math.max(now, LUNCH_FROM - 30)) >= LUNCH_MIN + p.t.minutes;
        if (now >= LUNCH_FROM - 75 || wait) {
          lunchNow();
          p = place(it);
          if (!p) {
            drop(it);
            continue;
          }
        } else cost += 90;
      }
    }
    if (asLunch) lunchDone = true;
    entries.push({ kind: "visita", r: it.r, variant: it.variant, variantLabel: it.variantLabel, start: p.start, end: p.end, travel: p.t.minutes ? p.t : null, lunch: asLunch || undefined });
    // Para ordenar se usa el traslado real aunque sea corto (no se muestra ni se cuenta en el horario).
    // Además pesa la distancia: evita ir y volver cruzando la ciudad aunque el metro tarde parecido.
    const meters = p.t.meters;
    cost += (p.t.minutes || (p.t.walk ?? 0)) + (meters / 1000) * 4 + (p.start - p.arrive) * 0.5;
    // Irse de una zona y volver más tarde el mismo día es el viaje peor aprovechado: cada zona, de una sola vez.
    if (visited && meters > ZONE_M && seen.some((x) => hopOf(x, it.pos).meters < ZONE_M)) cost += COMEBACK;
    seen.push(it.pos);
    // Seguir después de la hora de fin se puede, pero mejor si entra en el día.
    cost += Math.max(0, p.end - Math.max(p.start, to)) * 0.5;
    // El walking tour, a la mañana (suelen salir a las 10 u 11).
    if (isIntro(it)) cost += Math.max(0, p.start - 11 * 60) * INTRO_LATE;
    // "Mejor de mañana" es una preferencia suave: no justifica un zigzag.
    if (it.r.card.time_pref === "manana") cost += Math.max(0, p.start - 11 * 60) * 0.05;
    // De día, lo de afuera; los lugares cerrados que abren tarde, mejor a la noche.
    if (it.outdoor) cost += Math.max(0, p.end - to) * 0.05 + Math.max(0, p.end - (sunset + 30)) * 0.1;
    else if (it.hours && p.open[1] > to) cost += Math.max(0, sunset - p.start) * 0.03;
    now = p.end;
    pos = it.pos;
    visited = true;
    air = AIR;
    lastName = it.r.card.name;
  }
  if (!lunchDone) {
    if (now <= LUNCH_TOO_LATE && grid(Math.max(now, LUNCH_FROM - 30)) + LUNCH_MIN <= to) lunchNow();
    else cost += 120;
  }
  // También cuenta cómo termina el día: el viaje a lo de la noche (pasando por el alojamiento si sobra tiempo) o la vuelta.
  if (entries.length && ending) {
    const ride = (a: [number, number], b: [number, number]) => {
      const t = hopOf(a, b);
      return (t.minutes || (t.walk ?? 0)) + (t.meters / 1000) * 4;
    };
    const home = bedOf(day, base);
    if (!night) cost += ride(pos, home);
    else cost += night.at - now > NIGHT_BREAK ? ride(pos, home) + ride(home, night.pos) : ride(pos, night.pos);
  }
  return { entries, dropped, end: now, pos, cost };
}

// homeOf arma el par de coordenadas cada vez; acá tiene que ser siempre el mismo para recordar los viajes.
const beds = new WeakMap<CityDay, [number, number]>();
function bedOf(day: CityDay, base: [number, number]): [number, number] {
  let b = beds.get(day);
  if (!b) beds.set(day, (b = homeOf(day, base)));
  return b;
}

// Números al azar pero siempre los mismos: con los mismos votos sale siempre el mismo plan (mulberry32).
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(xs: T[], rand: () => number): T[] {
  const o = [...xs];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
}

function* permutations<T>(xs: T[]): Generator<T[]> {
  if (xs.length <= 1) {
    yield xs;
    return;
  }
  for (let i = 0; i < xs.length; i++) {
    const rest = [...xs.slice(0, i), ...xs.slice(i + 1)];
    for (const p of permutations(rest)) yield [xs[i], ...p];
  }
}

// Un orden armado alrededor de lo que tiene hora fija (un partido, un show): antes de cada turno se mete lo cercano
// que llega a tiempo, y el resto después, siempre yendo a lo más cercano.
function slotOrder(items: Item[], day: CityDay, base: [number, number]): Item[] {
  const wd = day.weekday;
  const fixed = items.filter((it) => slotFor(it, wd) != null).sort((a, b) => slotFor(a, wd)! - slotFor(b, wd)!);
  const free = items.filter((it) => slotFor(it, wd) == null);
  const order: Item[] = [];
  let [t] = window(day);
  let pos = base;
  let lunch = false;
  const go = (it: Item) => rawTravel(pos, it.pos).minutes;
  const fill = (deadline: number | null, target: Item | null) => {
    for (;;) {
      free.sort((a, b) => distance(pos, a.pos) - distance(pos, b.pos));
      const i = free.findIndex((x) => {
        const open = opening(x, wd);
        if (!open) return false;
        const start = Math.max(t + go(x), open[0]);
        const end = start + x.minutes;
        if (end > open[1]) return false;
        if (deadline === null || !target) return true;
        const extra = !lunch && end > LUNCH_FROM ? LUNCH_MIN : 0;
        return end + extra + rawTravel(x.pos, target.pos).minutes <= deadline;
      });
      if (i < 0) return;
      const x = free.splice(i, 1)[0];
      t = Math.max(t + go(x), opening(x, wd)![0]) + x.minutes;
      if (!lunch && t > LUNCH_FROM) {
        t += LUNCH_MIN;
        lunch = true;
      }
      pos = x.pos;
      order.push(x);
    }
  };
  for (const f of fixed) {
    fill(slotFor(f, wd)!, f);
    order.push(f);
    t = slotFor(f, wd)! + f.minutes;
    pos = f.pos;
  }
  fill(null, null);
  return [...order, ...free];
}

// Prueba órdenes posibles del día y se queda con el que no deja nada afuera y camina menos.
function simulate(items: Item[], day: CityDay, base: [number, number], sunset: number, night: NightPlan | null = null, ending = true): Sim & { cost: number } {
  if (!items.length) return runOrder([], day, base, sunset, night, Infinity, ending)!;
  let best = null as (Sim & { cost: number }) | null;
  let bestOrder = null as Item[] | null;
  const consider = (order: Item[]) => {
    const s = runOrder(order, day, base, sunset, night, best?.cost, ending);
    if (s && (!best || s.cost < best.cost)) [best, bestOrder] = [s, order];
  };
  if (items.length <= 5) for (const o of permutations(items)) consider(o);
  else {
    const wd = day.weekday;
    const closeAt = (it: Item) => opening(it, wd)?.[1] ?? 24 * 60;
    consider([...items].sort((a, b) => closeAt(a) - closeAt(b) || b.minutes - a.minutes));
    consider([...items].sort((a, b) => b.minutes - a.minutes));
    // Vecino más cercano desde el alojamiento.
    const rest = [...items];
    const nn: Item[] = [];
    let at = base;
    while (rest.length) {
      rest.sort((a, b) => distance(at, a.pos) - distance(at, b.pos));
      const x = rest.shift()!;
      nn.push(x);
      at = x.pos;
    }
    consider(nn);
    consider(slotOrder(items, day, base));
    const rand = dice(1234567);
    for (let k = 0; k < 120; k++) {
      consider(shuffled(items, rand));
    }
    // Y desde el mejor, se retoca: pasar una cosa a otro lugar del día mientras mejore.
    for (let better = true; better; ) {
      better = false;
      const from = bestOrder!;
      const was = best!.cost;
      for (let i = 0; i < from.length; i++)
        for (let j = 0; j < from.length; j++) {
          if (i === j) continue;
          const o = [...from];
          const [x] = o.splice(i, 1);
          o.splice(j, 0, x);
          consider(o);
        }
      if (best!.cost < was - 0.01) better = true;
    }
  }
  return best!;
}

// Cuánto del horario de 9 a 19 (o el del día) está ocupado: visitas, almuerzo y traslados entre paradas.
// La ida a la primera parada y lo de después de las 19 no cuentan.
function busyMinutes(entries: Entry[], from: number, to: number) {
  let sum = 0;
  entries.forEach((e, i) => {
    sum += Math.max(0, Math.min(e.end, to) - Math.max(e.start, from));
    if (i > 0 && e.kind === "visita" && e.travel && e.start <= to) sum += e.travel.minutes;
  });
  return sum;
}

// Cuánto queda libre en el día. Si hay que salir antes para lo de la noche (un partido), se cuenta hasta esa hora.
function freeOf(d: ItineraryDay) {
  const until = d.night ? Math.min(d.end, d.night.start - (d.night.travel?.minutes ?? 0)) : d.end;
  return Math.max(0, until - d.start - busyMinutes(d.entries, d.start, until));
}

function capacity(day: CityDay) {
  const [from, to] = window(day);
  return to - from - (eatsLunch(from, to) ? LUNCH_MIN : 0);
}

// Un walking tour sirve para ubicarse en la ciudad: va lo antes posible, en un día en que se pueda hacer con luz
// (si ese día recién llegan al mediodía, primero se come).
const intros = new WeakMap<CardResult, boolean>();
const isIntroCard = (r: CardResult) => {
  if (!intros.has(r)) intros.set(r, /walking tour/i.test(r.card.name));
  return intros.get(r)!;
};
const isIntro = (it: Item) => isIntroCard(it.r);
function introFits(it: Item, day: CityDay, sunset: number) {
  const [from, to] = window(day);
  const start = from >= LUNCH_FROM - 30 && eatsLunch(from, to) ? from + LUNCH_MIN : from;
  return start + it.minutes <= sunset + 30;
}
const EARLY_KM = 5; // cada día que se atrasa el walking tour pesa como 5 km de desvío

// Lo que entra al general: lo que va seguro (core) y lo de "si da el tiempo" (extra), de más a menos votado.
function chooseItems(results: Results, decisions: Record<string, Decision>) {
  const decided = Object.values(decisions).length > 0;
  const pick = (r: CardResult): "core" | "extra" | null => {
    const s = decisions[r.card.id]?.status;
    if (s === "nofue") return null;
    if (decided) return s === "va" ? "core" : s === "quizas" ? "extra" : null;
    // Sin mesa: el general es solo lo que tuvo quórum; los subgrupos van al itinerario de cada uno.
    if (r.category === "total" || r.category === "match") return "core";
    return null;
  };
  const byScore = (a: CardResult, b: CardResult) => b.score - a.score || b.musts.length - a.musts.length || a.card.name.localeCompare(b.card.name);
  const chosen = results.cards
    .map((r) => ({ r, kind: pick(r) }))
    .filter((x): x is { r: CardResult; kind: "core" | "extra" } => !!x.kind)
    .sort((a, b) => (a.kind === b.kind ? byScore(a.r, b.r) : a.kind === "core" ? -1 : 1));
  return { decided, items: chosen.map(({ r, kind }) => toItem(r, kind === "core", decisions[r.card.id]?.variant ?? r.topVariant)) };
}

const visitIds = (plan: Itinerary) =>
  new Set(plan.days.flatMap((d) => [...d.entries, ...(d.night ? [d.night] : [])]).filter((e): e is Visit => e.kind === "visita").map((e) => e.r.card.id));

// Cuánto pesa algo para el grupo: los votos, y un poco más cada imperdible.
const rank = (r: CardResult) => Math.max(0, r.score) * 150 + r.musts.length * 400;

// Una excursión de día entero se lleva un día completo, así que compite con todo lo que entraría ese día:
// entra solo si, para hacerle lugar, no queda afuera nada que el grupo haya votado igual o más que ella.
// Devuelve varios planes posibles para el grupo: cuál conviene se decide mirando cómo le queda a cada uno (ver buildAll).
function groupPlans(results: Results, city: City, decisions: Record<string, Decision>, zoneNames: Record<string, string>): Itinerary[] {
  const reserved = new Map<string, string>();
  let [best] = assemble(results, city, decisions, zoneNames, reserved);
  const core = chooseItems(results, decisions).items.filter((x) => x.core);
  const out: { r: CardResult; reason: string }[] = [];

  for (const it of core.filter((x) => x.fullDay).sort((a, b) => rank(b.r) - rank(a.r))) {
    const open = city.days.filter((d) => canDo(it, d.weekday));
    const options = open.filter((d) => ![...reserved.values()].includes(d.date) && fullDaySpan(d, it));
    if (!options.length) {
      out.push({ r: it.r, reason: open.length ? "Es de día entero y no hay un día completo libre para hacerla." : notOpen(it) });
      continue;
    }
    const before = visitIds(best);
    let win: { plan: Itinerary; date: string; lost: number } | null = null;
    let blocker: CardResult | null = null;
    for (const d of options) {
      const [trial] = assemble(results, city, decisions, zoneNames, new Map([...reserved, [it.r.card.id, d.date]]));
      const after = visitIds(trial);
      const displaced = core.filter((x) => before.has(x.r.card.id) && !after.has(x.r.card.id)).map((x) => x.r);
      const stronger = displaced.filter((r) => rank(r) >= rank(it.r)).sort((a, b) => rank(b) - rank(a))[0];
      if (stronger) {
        if (!blocker || rank(stronger) > rank(blocker)) blocker = stronger;
        continue;
      }
      const lost = displaced.reduce((sum, r) => sum + rank(r), 0) + absent(d, it.r) * 1000;
      if (!win || lost < win.lost) win = { plan: trial, date: d.date, lost };
    }
    if (win) {
      reserved.set(it.r.card.id, win.date);
      best = win.plan;
    } else out.push({ r: it.r, reason: `Es de día entero y, para hacerle lugar, quedaba afuera ${blocker!.card.name}, que está igual o más votado.` });
  }
  // Con los días de excursión ya decididos, la pasada final reacomoda entre días: para viajar menos
  // y para que cada cosa caiga, dentro de lo posible, un día en que estén los que la votaron.
  return assemble(results, city, decisions, zoneNames, reserved, true).map((plan) => {
    const scheduled = visitIds(plan);
    return { ...plan, leftovers: [...plan.leftovers, ...out].filter((l) => !scheduled.has(l.r.card.id)) };
  });
}

// Arma el itinerario con las excursiones de día entero ya decididas (reserved: carta -> fecha).
function assemble(
  results: Results,
  city: City,
  decisions: Record<string, Decision>,
  zoneNames: Record<string, string>,
  reserved: Map<string, string>,
  polish = false,
): Itinerary[] {
  const fill = true;
  const base: [number, number] = [city.base.lat, city.base.lng];
  const sunset = toMin(city.sunset);
  const { decided, items } = chooseItems(results, decisions);

  const days = city.days.map((day) => ({ day, items: [] as Item[], fullDay: null as Item | null, night: null as Item | null, trip: null as string | null }));
  const far = (it: Item) => distance(base, it.pos) > FAR;
  const zoneLabel = (z: string) => (zoneNames[z] ?? z).replace(/ \(excursi[oó]n[^)]*\)/, "");
  const leftovers: { r: CardResult; reason: string }[] = [];

  // 1) Excursiones de día entero: las que se ganaron su día (ver groupPlans).
  for (const it of items.filter((x) => x.fullDay && x.core)) {
    const d = days.find((x) => x.day.date === reserved.get(it.r.card.id));
    if (!d) continue;
    d.fullDay = it;
    d.trip = it.r.card.zone;
  }

  // 1b) Excursiones de unas horas (lo que queda lejos): toda la zona va junta en un día reservado para ir.
  const clusters = new Map<string, Item[]>();
  for (const it of items.filter((x) => x.core && !x.night && !x.fullDay && far(x))) {
    if (!clusters.has(it.r.card.zone)) clusters.set(it.r.card.zone, []);
    clusters.get(it.r.card.zone)!.push(it);
  }
  const free = () => days.filter((d) => !d.fullDay && !d.trip);
  const maxTrips = Math.max(1, Math.floor(days.filter((d) => !d.fullDay).length / 2));
  let trips = 0;
  const ranked = [...clusters.entries()].sort((a, b) => b[1].reduce((s, x) => s + x.r.score, 0) - a[1].reduce((s, x) => s + x.r.score, 0));
  for (const [zone, list] of ranked) {
    const fits = (d: (typeof days)[number]) => list.filter((it) => canDo(it, d.day.weekday)).length;
    const miss = (d: (typeof days)[number]) => list.reduce((sum, it) => sum + absent(d.day, it.r), 0);
    const d = trips < maxTrips ? free().filter((x) => fits(x) > 0).sort((a, b) => fits(b) - fits(a) || miss(a) - miss(b) || capacity(b.day) - capacity(a.day))[0] : undefined;
    if (!d) {
      for (const it of list) leftovers.push({ r: it.r, reason: `Queda en ${zoneLabel(zone)} y no hay un día libre para ir hasta allá.` });
      continue;
    }
    trips++;
    d.trip = zone;
    for (const it of list) {
      if (canDo(it, d.day.weekday)) {
        it.pinned = true;
        d.items.push(it);
      }
      else leftovers.push({ r: it.r, reason: `Queda en ${zoneLabel(zone)}, ${notOpen(it).charAt(0).toLowerCase()}${notOpen(it).slice(1)}` });
    }
  }

  // 2) Lo de la noche: uno por noche, aparte del paseo. Si es lejos, solo la noche del día que se va para allá.
  const lateBack = (it: Item, x: (typeof days)[number]) => !!x.fullDay && (fullDaySpan(x.day, x.fullDay)?.[1] ?? 0) > nightStart(it, x.day) - NIGHT_GAP;
  const nightOk = (it: Item, x: (typeof days)[number]) =>
    !x.night && nightFits(it, x.day, base) && !lateBack(it, x) && canDo(it, x.day.weekday) && (!far(it) || x.trip === it.r.card.zone);
  for (const it of items.filter((x) => x.night && !x.fullDay)) {
    // Primero las noches con horario fijo; entre esas, la noche en que están más de los que lo votaron.
    const ok = days.filter((x) => nightOk(it, x));
    const fixed = ok.filter((x) => slotFor(it, x.day.weekday) !== undefined);
    const d = (fixed.length ? fixed : ok).sort((a, b) => absent(a.day, it.r, true) - absent(b.day, it.r, true))[0];
    if (d && (it.core || fill)) d.night = it;
    else if (it.core)
      leftovers.push({
        r: it.r,
        reason: !days.some((x) => canDo(it, x.day.weekday))
          ? notOpen(it)
          : far(it)
            ? days.some((x) => x.trip === it.r.card.zone && x.day.limit && !nightFits(it, x.day, base))
              ? `Es de noche en ${zoneLabel(it.r.card.zone)} y el día que van para allá sale el viaje esa noche: no llegan a volver a tiempo.`
              : `Es de noche en ${zoneLabel(it.r.card.zone)} y no hay un día que termine allá.`
            : days.some((x) => x.day.limit && canDo(it, x.day.weekday) && !nightFits(it, x.day, base))
              ? "Es de noche y la única noche libre es la del viaje: no llega a terminar antes de salir."
              : "Es de noche y no quedó una noche libre.",
      });
  }

  // 3) El resto se reparte por cercanía: cada cosa va al día cuyo recorrido le queda más cerca y donde entra.
  const load = (d: (typeof days)[number]) => d.items.reduce((s, x) => s + x.minutes + 20, 0);
  // Cuánto se atrasa un walking tour si va ese día (0 para todo lo demás).
  const late = (it: Item, d: (typeof days)[number]) => (isIntro(it) ? (days.indexOf(d) + (introFits(it, d.day, sunset) ? 0 : days.length)) * EARLY_KM : 0);
  const center = (d: (typeof days)[number]): [number, number] =>
    d.items.length ? [d.items.reduce((s, x) => s + x.pos[0], 0) / d.items.length, d.items.reduce((s, x) => s + x.pos[1], 0) / d.items.length] : base;
  const day = items.filter((x) => !x.night && !x.fullDay);
  const unplaced: Item[] = [];
  // El walking tour elige día primero y no se negocia: después, lo demás se acomoda alrededor.
  const near = day.filter((x) => x.core && !far(x));
  for (const it of near.filter(isIntro)) it.pinned = true;
  for (const it of [...near.filter(isIntro), ...near.filter((x) => !isIntro(x))]) {
    let best: { d: (typeof days)[number]; cost: number } | null = null;
    for (const d of days) {
      if (d.fullDay || !canDo(it, d.day.weekday)) continue;
      const extra = opensLate(it) && lateEnd(d.day) ? lateEnd(d.day)! - window(d.day)[1] : 0;
      if (load(d) + it.minutes + 20 > capacity(d.day) + extra) continue;
      let cost = distance(center(d), it.pos) / 1000 + absent(d.day, it.r) * ABSENT_KM + late(it, d);
      if (it.r.card.preferred_days.includes(d.day.weekday)) cost -= 5;
      if (slotFor(it, d.day.weekday) !== undefined) cost -= 5;
      cost += load(d) / 120; // que los días queden parejos
      if (d.trip) cost += 8; // el día de excursión, mejor no cargarlo
      if (!best || cost < best.cost) best = { d, cost };
    }
    if (best) best.d.items.push(it);
    else if (days.some((d) => canDo(it, d.day.weekday))) unplaced.push(it); // se prueba de verdad más abajo
    else leftovers.push({ r: it.r, reason: notOpen(it) });
  }

  // 4) Se simula cada día; lo que no entra se prueba en otro día, y al final se rellena con lo de "si da el tiempo".
  type Plan = (typeof days)[number];
  const sims = new Map<Plan, Sim>();
  // Si esa noche hay plan, el día termina antes de que arranque.
  const nightOf = (d: Plan) => nightPlan(d.night, d.day);
  let ending = true; // si al ordenar cada día cuenta también cómo termina
  // La misma lista de cosas en el mismo día da siempre lo mismo: se simula una sola vez.
  const memo = new Map<string, Sim & { cost: number }>();
  const simulateDay = (list: Item[], d: Plan) => {
    const sorted = [...list].sort((a, b) => (a.r.card.id < b.r.card.id ? -1 : 1));
    const key = `${ending ? "" : "~"}${d.day.date}|${d.night?.r.card.id ?? ""}|${sorted.map((x) => x.r.card.id + (x.pinned ? "!" : "")).join(",")}`;
    let s = memo.get(key);
    if (!s) memo.set(key, (s = simulate(sorted, d.day, base, sunset, nightOf(d), ending)));
    return s;
  };
  const run = (d: Plan) => {
    const s = simulateDay(d.items, d);
    sims.set(d, s);
    return s;
  };
  const retry: Item[] = [...unplaced];
  for (const d of days) {
    if (d.fullDay) continue;
    const s = run(d);
    for (const x of s.dropped) {
      d.items = d.items.filter((y) => y !== x);
      retry.push(x);
    }
    if (s.dropped.length) run(d);
  }
  // Lo que vale algo para el grupo: lo que va seguro más que lo de "si da el tiempo", lo más votado más que lo menos,
  // y lo que tiene hora fija (un partido, un show) mucho más, porque no se puede pasar a otro momento.
  const value = (x: Item) =>
    weight(x) + (x.r.card.slots.length ? 25000 : 0);
  // Si alguien que lo votó ese día no está, para esa persona es como si no se hiciera. Y lo que votaron todos se hace
  // con todos: si hay otro día posible, vale más eso que meter una cosa más (pero menos que no hacerlo).
  const missing = (d: Plan, x: Item) => {
    const n = absent(d.day, x.r);
    if (!n) return 0;
    const own = 10000 + Math.max(0, x.r.score) * 150 + x.r.musts.length * 400;
    return Math.min(n * (x.r.category === "total" ? 8000 : 2500), own * 0.9);
  };
  // Qué tan bien queda un día con esas cosas (menos es mejor): lo que se viaja y se espera, lo que no entra,
  // quiénes faltan y cuánto se atrasa el walking tour.
  const worth = (d: Plan, list: Item[]) => simulateDay(list, d).cost + list.reduce((sum, x) => sum + missing(d, x) + late(x, d) * 60, 0);

  // Suma algo al día donde mejor queda (entre los días en que entra sin sacar nada).
  const tryAdd = (it: Item) => {
    let best: { d: Plan; delta: number } | null = null;
    for (const d of days) {
      if (d.fullDay || !canDo(it, d.day.weekday) || (far(it) && d.trip !== it.r.card.zone)) continue;
      const list = [...d.items, it];
      if (simulateDay(list, d).dropped.length) continue;
      const delta = worth(d, list) - worth(d, d.items);
      if (!best || delta < best.delta) best = { d, delta };
    }
    const win = best as { d: Plan } | null;
    if (!win) return false;
    win.d.items.push(it);
    run(win.d);
    return true;
  };
  retry.sort((a, b) => b.r.score - a.r.score || b.r.musts.length - a.r.musts.length);
  let stillOut: Item[] = [];
  for (const it of retry) if (!tryAdd(it)) stillOut.push(it);

  // Reacomodo entre días: se pasa una cosa a otro día, o se cruzan dos, cuando así el conjunto queda mejor
  // (se viaja menos, están más de los que lo votaron) y todo sigue entrando. Lo que tiene hora fija y las excursiones no se tocan.
  const nearest = (a: Item, list: Item[]) => list.reduce((m, x) => (x === a ? m : Math.min(m, distance(a.pos, x.pos))), Infinity);
  const refine = () => {
    const free = (x: Item) => !x.pinned && !far(x);
    const open = days.filter((d) => !d.fullDay);
    for (let round = 0; round < 4; round++) {
      let moved = false;
      for (const X of open) {
        for (const a of X.items.filter(free)) {
          if (!X.items.includes(a)) continue;
          let best: { Y: Plan; nx: Item[]; ny: Item[]; delta: number } | null = null;
          const now = worth(X, X.items);
          const without = X.items.filter((x) => x !== a);
          for (const Y of open) {
            if (Y === X || !canDo(a, Y.day.weekday)) continue;
            const closer = nearest(a, Y.items) < nearest(a, X.items) || missing(Y, a) < missing(X, a) || late(a, Y) < late(a, X);
            const there = worth(Y, Y.items);
            const tryIt = (nx: Item[], ny: Item[]) => {
              const delta = worth(X, nx) + worth(Y, ny) - now - there;
              if (delta < -5 && (!best || delta < best.delta)) best = { Y, nx, ny, delta };
            };
            if (closer) tryIt(without, [...Y.items, a]);
            for (const b of Y.items.filter(free)) {
              if (!canDo(b, X.day.weekday)) continue;
              if (!closer && !(nearest(b, without) < nearest(b, Y.items)) && !(missing(X, b) < missing(Y, b))) continue;
              tryIt([...without, b], [...Y.items.filter((x) => x !== b), a]);
            }
          }
          const win = best as { Y: Plan; nx: Item[]; ny: Item[] } | null;
          if (!win) continue;
          X.items = win.nx;
          win.Y.items = win.ny;
          run(X);
          run(win.Y);
          moved = true;
        }
      }
      if (!moved) break;
    }
    // Con los días mejor armados puede entrar algo que había quedado afuera.
    stillOut = stillOut.filter((it) => !tryAdd(it));
  };
  if (polish) refine();

  // Lo que quedó afuera: se prueba meterlo en cada día, primero haciéndole lugar (se pasa una cosa de ese día a otro
  // donde entre) y si no sacando lo que haga falta. Se elige la forma en que el conjunto queda mejor, y solo si el grupo gana.
  const total = () => days.reduce((sum, d) => sum + (d.fullDay ? 0 : worth(d, d.items)), 0) + stillOut.reduce((sum, x) => sum + value(x), 0);
  const snapshot = () => ({ items: days.map((x) => [...x.items]), sims: new Map(sims), out: [...stillOut] });
  const restore = (state: ReturnType<typeof snapshot>) => {
    days.forEach((x, i) => (x.items = [...state.items[i]]));
    sims.clear();
    state.sims.forEach((v, k) => sims.set(k, v));
    stillOut = [...state.out];
  };
  for (let round = 0; round < 3; round++) {
    let changed = false;
    stillOut.sort((a, b) => value(b) - value(a));
    for (const it of [...stillOut]) {
      if (!stillOut.includes(it)) continue;
      const before = snapshot();
      const was = total();
      let best: { total: number; state: ReturnType<typeof snapshot> } | null = null;
      const keep = () => {
        const t = total();
        if (t < was - 1 && (!best || t < best.total)) best = { total: t, state: snapshot() };
      };
      for (const d of days) {
        if (d.fullDay || !canDo(it, d.day.weekday) || (far(it) && d.trip !== it.r.card.zone)) continue;
        for (const b of d.items.filter((x) => !x.pinned && !far(x))) {
          const list = [...d.items.filter((x) => x !== b), it];
          if (simulateDay(list, d).dropped.length) continue;
          d.items = list;
          run(d);
          stillOut = before.out.filter((x) => x !== it);
          if (tryAdd(b)) keep();
          restore(before);
        }
        // Se fuerza a que entre (como si fuera fijo) para ver qué hay que sacar.
        const wasPinned = it.pinned;
        it.pinned = true;
        const s = simulate([...d.items, it], d.day, base, sunset, nightOf(d), ending);
        it.pinned = wasPinned;
        if (s.dropped.includes(it)) continue;
        d.items = [...d.items, it].filter((x) => !s.dropped.includes(x));
        run(d);
        stillOut = before.out.filter((x) => x !== it);
        stillOut.push(...s.dropped.filter((x) => !tryAdd(x)));
        keep();
        restore(before);
      }
      const win = best as { state: ReturnType<typeof snapshot> } | null;
      if (!win) continue;
      restore(win.state);
      changed = true;
    }
    if (!changed) break;
  }
  if (polish) refine();

  // Los cambios de a uno o de a dos se traban: a veces, para no cruzar la ciudad dos veces, hay que mover tres cosas a la vez.
  // Acá se prueban muchos cambios entre días al azar (siempre los mismos), aceptando al principio alguno que empeore un poco,
  // y queda el mejor reparto que aparezca.
  const explore = (seed: number) => {
    const open = days.filter((d) => !d.fullDay);
    if (open.length < 2) return;
    const rand = dice(seed);
    const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
    let now = total();
    let best = { total: now, state: snapshot() };
    for (let k = 0; k < EXPLORE; k++) {
      const next = new Map<Plan, Item[]>();
      const list = (d: Plan) => next.get(d) ?? d.items;
      const take = (d: Plan) => {
        const x = pick(list(d).filter((y) => !y.pinned && !far(y)));
        if (x) next.set(d, list(d).filter((y) => y !== x));
        return x;
      };
      const ring = shuffled(open, rand).slice(0, rand() < 0.3 ? 3 : 2);
      const moved = ring.map((d, i) => (i === 0 || ring.length === 3 || rand() < 0.65 ? take(d) : undefined));
      let out = [...stillOut];
      const extra = out.length && rand() < 0.3 ? pick(out) : undefined;
      if (extra && !far(extra)) {
        out = out.filter((x) => x !== extra);
        moved.push(extra);
      }
      let ok = moved.some(Boolean);
      moved.forEach((x, i) => {
        if (!x || !ok) return;
        const to = ring[(i + 1) % ring.length];
        if (!canDo(x, to.day.weekday)) ok = false;
        else next.set(to, [...list(to), x]);
      });
      if (!ok || [...next].some(([d, xs]) => simulateDay(xs, d).dropped.length > 0)) continue;
      let t = now;
      for (const [d, xs] of next) t += worth(d, xs) - worth(d, d.items);
      if (extra && !out.includes(extra)) t -= value(extra);
      if (t - now > HEAT * (1 - k / EXPLORE) * rand()) continue;
      for (const [d, xs] of next) d.items = xs;
      stillOut = out;
      now = t;
      if (t < best.total - 1) best = { total: t, state: snapshot() };
    }
    restore(best.state);
    for (const d of open) run(d);
  };
  // De acá sale más de un plan posible: cada búsqueda arranca del mismo lugar con otros números al azar. La mitad cuenta
  // el viaje del final del día y la mitad no, porque a veces así aparece un reparto mejor (igual se comparan todos con todo).
  const start = snapshot();
  const finish = (regroup: boolean): Itinerary => {
    const left = [...leftovers];
    for (const it of stillOut) left.push({ r: it.r, reason: noRoom(it) });

    // Los días en que falta alguien se arman, dentro de lo posible, con lo que esa persona no votó:
    // se intercambian cosas con los otros días mientras todo siga entrando.
    if (regroup) {
      const movable = (x: Item) => !x.pinned && !far(x) && !isIntro(x);
      let tries = 0;
      for (const X of days.filter((d) => !d.fullDay && d.items.some((x) => absent(d.day, x.r) > 0))) {
        const pairs: { a: Item; b: Item; Y: (typeof days)[number]; gain: number }[] = [];
        for (const a of X.items.filter(movable))
          for (const Y of days.filter((d) => d !== X && !d.fullDay))
            for (const b of Y.items.filter(movable)) {
              const gain = absent(X.day, a.r) + absent(Y.day, b.r) - absent(X.day, b.r) - absent(Y.day, a.r);
              if (gain > 0 && canDo(a, Y.day.weekday) && canDo(b, X.day.weekday)) pairs.push({ a, b, Y, gain });
            }
        pairs.sort((p, q) => q.gain - p.gain || Math.abs(p.a.minutes - p.b.minutes) - Math.abs(q.a.minutes - q.b.minutes));
        for (const p of pairs) {
          if (tries >= 40) break;
          if (!X.items.includes(p.a) || !p.Y.items.includes(p.b)) continue; // ya se movió en otro intercambio
          tries++;
          const nx = X.items.map((x) => (x === p.a ? p.b : x));
          const ny = p.Y.items.map((x) => (x === p.b ? p.a : x));
          const sx = simulateDay(nx, X);
          if (sx.dropped.length) continue;
          const sy = simulateDay(ny, p.Y);
          if (sy.dropped.length) continue;
          X.items = nx;
          p.Y.items = ny;
          sims.set(X, sx);
          sims.set(p.Y, sy);
        }
      }
    }
    let extras = 0;
    if (fill) {
      const isPlanned = (id: string) => days.some((d) => d.items.some((x) => x.r.card.id === id) || d.fullDay?.r.card.id === id);
      for (const it of day.filter((x) => !x.core)) {
        if (it.coveredBy && isPlanned(it.coveredBy)) continue;
        if (tryAdd(it)) extras++;
      }
    }

    // 5) Armado final.
    const out: ItineraryDay[] = days.map((d) => {
      const [from, to] = window(d.day);
      let evening = d.night;
      const mk = (it: Item, start: number, end: number, extra: Partial<Visit> = {}): Visit => ({
        kind: "visita",
        r: it.r,
        variant: it.variant,
        variantLabel: it.variantLabel,
        start,
        end,
        travel: null,
        ...extra,
      });
      if (evening && far(evening) && !d.fullDay && !(sims.get(d)?.entries ?? []).some((e) => e.kind === "visita" && e.r.card.zone === evening!.r.card.zone)) {
        left.push({ r: evening.r, reason: `Es de noche en ${zoneLabel(evening.r.card.zone)} y no hay un día que termine allá.` });
        evening = null;
      }
      const dayEntries = d.fullDay ? [] : (sims.get(d)?.entries ?? []);
      const night = evening ? mk(evening, nightAfter(evening, d.day, dayEntries), 0) : null;
      if (night) night.end = night.start + evening!.minutes;
      if (d.fullDay) {
        const [start, end] = fullDaySpan(d.day, d.fullDay) ?? [from, to];
        return { day: d.day, start: from, end: to, entries: [mk(d.fullDay, start, end, { fullDay: true })], night, freeMinutes: Math.max(0, to - end) };
      }
      const s = sims.get(d) ?? simulateDay(d.items, d);
      const done: ItineraryDay = { day: d.day, start: from, end: to, entries: s.entries, night, freeMinutes: 0 };
      if (night) night.travel = toNight(done, base);
      return { ...done, freeMinutes: freeOf(done) };
    });

    const scheduled = new Set(out.flatMap((d) => [...d.entries, ...(d.night ? [d.night] : [])]).filter((e): e is Visit => e.kind === "visita").map((e) => e.r.card.id));
    const coreItems = items.filter((x) => x.core);
    const cost = items.filter((x) => scheduled.has(x.r.card.id)).reduce((s, x) => s + x.cost, 0);
    return {
      person: null,
      source: decided ? "mesa" : "votos",
      days: out,
      leftovers: left.filter((l) => !scheduled.has(l.r.card.id)),
      mineLeftovers: [],
      cost,
      core: coreItems.length,
      coreScheduled: coreItems.filter((x) => scheduled.has(x.r.card.id)).length,
      extras,
    };
  };

  if (!polish) return [finish(false)];
  const plans = new Map<string, Itinerary>();
  for (let k = 0; k < TRIES * 2; k++) {
    ending = k % 2 === 0;
    restore(start);
    for (const d of days) if (!d.fullDay) run(d);
    explore(1 + Math.floor(k / 2));
    refine();
    const found = snapshot();
    for (const regroup of [false, true]) {
      restore(found);
      const plan = finish(regroup);
      const key = plan.days.map((d) => [...d.entries, d.night].map((e) => (e?.kind === "visita" ? `${e.r.card.id}@${e.start}` : "")).join(",")).join("|");
      if (!plans.has(key)) plans.set(key, plan);
    }
  }
  return [...plans.values()];
}

// ---------- Itinerario de cada uno ----------
// Parte del general sin mover nada. A cada uno le saca lo que cae cuando no está (llega después o se va antes)
// y mete en los huecos lo que votó y no tuvo quórum, como planes de subgrupo: van juntos, el mismo día y a la misma hora.
// Cuando unos hacen algo aparte, los demás también tienen lo suyo a esa hora (ver personalizeAll).

const DAY_NAME: Record<Weekday, string> = { mon: "lunes", tue: "martes", wed: "miércoles", thu: "jueves", fri: "viernes", sat: "sábado", sun: "domingo" };
const dayName = (d: CityDay) => `${DAY_NAME[d.weekday]} ${Number(d.date.slice(8))}`;

function posOf(e: Entry, prev: [number, number]): [number, number] {
  return e.kind === "visita" ? [e.r.card.lat, e.r.card.lng] : prev;
}

// Dónde termina el día hasta ahora (para el viaje a lo de la noche y para volver).
function lastPos(d: ItineraryDay, base: [number, number]): [number, number] {
  return d.entries.reduce((p, e) => posOf(e, p), base);
}

// Dónde duermen esa noche: casi siempre el mismo lugar del que salieron.
export const homeOf = (day: CityDay, base: [number, number]): [number, number] => (day.sleep ? [day.sleep.lat, day.sleep.lng] : base);

// Cómo se llega a lo de la noche: desde el alojamiento si pasan por ahí antes, o directo desde lo último del día.
function toNight(d: ItineraryDay, base: [number, number]): Travel | null {
  const go = (nightBreak(d, base) ?? nightGo(d, base))?.go;
  return go?.minutes ? go : null;
}

type Gap = { lo: number; hi: number; index: number; detour: number };

// Entre qué horas puede empezar algo en cada hueco de un día, sin mover lo que ya está, y cuánto desvío agrega
// (lo que se suma de viaje respecto de ir directo).
function gapsFor(d: ItineraryDay, it: Item, base: [number, number], sunset: number): Gap[] {
  if (d.away || d.entries.some((e) => e.kind === "visita" && e.fullDay)) return [];
  const wd = d.day.weekday;
  const open = opening(it, wd);
  const slot = slotFor(it, wd);
  if (!open || slot === null) return [];
  const [dayFrom, dayTo] = window(d.day);
  // Al final del día: hasta la hora de fin, o más tarde si se puede (sin pisar el plan de la noche).
  // No vale para quien ese día se va antes que el grupo.
  const late = d.end >= dayTo ? lateEnd(d.day) : null;
  const lastLimit = late && canGoLate(it) ? Math.min(late, d.night ? d.night.start - nightGap(it.pos, posOf(d.night, base)) : late) : d.end;
  const parkLimit = it.r.card.category === "parque" ? Math.min(d.end, sunset + 30) : Infinity;
  // Si lo de la noche tiene hora (un partido), lo que se sume termina con tiempo para llegar.
  const nightCap = d.night && fixedNight(d.night, wd) ? d.night.start - nightGap(it.pos, [d.night.r.card.lat, d.night.r.card.lng]) : Infinity;
  // A la hora de inicio ya se está en la primera parada, salvo el día que llegan o si esa persona arranca más tarde.
  const fromLodging = d.day.kind !== "llegada" && d.start <= dayFrom;
  const raw = (a: [number, number], b: [number, number]) => rawTravel(a, b).minutes + (distance(a, b) / 1000) * 4;
  const out: Gap[] = [];
  let prevEnd = d.start;
  let prevPos = base;
  const blocks = [...d.entries, null];
  // Igual que en el general: entre dos visitas siempre queda un rato, y todo arranca en punto o de a cuartos.
  const hop = (a: [number, number], b: [number, number]) => Math.max(travel(a, b).minutes, AIR);
  for (let i = 0; i < blocks.length; i++) {
    const next = blocks[i];
    const prev = i > 0 ? blocks[i - 1] : null;
    const arrive = i === 0 && fromLodging ? Math.max(prevEnd, leaveTime(dayFrom) + travel(base, it.pos).minutes) : prevEnd + (prev?.kind === "visita" ? hop(prevPos, it.pos) : travel(prevPos, it.pos).minutes);
    const lo = grid(Math.max(arrive, open[0]));
    const nextPos = next ? posOf(next, it.pos) : null;
    const after = next?.kind === "visita" ? hop(it.pos, nextPos!) : 0;
    const hi = Math.min(next ? next.start - after : lastLimit, open[1], parkLimit, nightCap) - it.minutes;
    const detour = raw(prevPos, it.pos) + (nextPos ? raw(it.pos, nextPos) - raw(prevPos, nextPos) : 0);
    if (slot !== undefined) {
      if (slot >= arrive && slot <= hi) out.push({ lo: slot, hi: slot, index: i, detour });
    } else if (hi >= lo) out.push({ lo, hi, index: i, detour });
    if (next) {
      prevEnd = next.end;
      prevPos = posOf(next, prevPos);
    }
  }
  return out;
}

function insertAt(d: ItineraryDay, it: Item, index: number, start: number, base: [number, number]): Visit {
  let prevPos = base;
  for (const e of d.entries.slice(0, index)) prevPos = posOf(e, prevPos);
  const t1 = travel(prevPos, it.pos);
  const v: Visit = { kind: "visita", r: it.r, variant: it.variant, variantLabel: it.variantLabel, start, end: start + it.minutes, travel: t1.minutes ? t1 : null };
  const next = d.entries[index];
  if (next?.kind === "visita") {
    const t2 = travel(it.pos, [next.r.card.lat, next.r.card.lng]);
    next.travel = t2.minutes ? t2 : null;
  }
  d.entries.splice(index, 0, v);
  return v;
}

function personalizeAll(general: Itinerary, results: Results, city: City, decisions: Record<string, Decision>, members: string[]): Record<string, Itinerary> {
  const base: [number, number] = [city.base.lat, city.base.lng];
  const sunset = toMin(city.sunset);
  const clone = (e: Entry): Entry => ({ ...e, travel: e.kind === "visita" && e.travel ? { ...e.travel } : undefined }) as Entry;
  const inGeneral = visitIds(general);
  const groupLeft = new Set(general.leftovers.map((l) => l.r.card.id));
  type Left = { r: CardResult; reason: string };
  const plans = new Map<string, { days: ItineraryDay[]; left: Left[]; added: number }>();

  // 1) El general de cada uno, recortado a las horas en que está.
  for (const m of members) {
    const left: Left[] = [];
    const days = general.days.map((d): ItineraryDay => {
      const copy: ItineraryDay = { ...d, entries: d.entries.map(clone), night: d.night ? { ...d.night } : null };
      // Si en algo del grupo esa persona eligió otra opción (ver de afuera en vez de subir, por ejemplo), se le avisa.
      for (const e of [...copy.entries, ...(copy.night ? [copy.night] : [])]) {
        if (e.kind !== "visita") continue;
        const own = e.r.variants.find((v) => v.names.includes(m));
        if (own && own.id !== e.variant) e.mine = own.label;
      }
      const w = d.day.people?.[m];
      if (w === undefined) return copy; // sin el viaje cargado se asume que están todos
      const start = Math.max(d.start, w ? toMin(w.from) : d.end);
      const end = Math.min(d.end, w ? toMin(w.to) : d.start);
      const mine = (e: Entry): e is Visit => e.kind === "visita" && e.r.likers.includes(m);
      if (end - start < Math.min(MIN_STAY, d.end - d.start)) {
        for (const e of copy.entries.filter(mine)) left.push({ r: e.r, reason: `El grupo va el ${dayName(d.day)} de ${fmt(e.start)} a ${fmt(e.end)} y a esa hora no estás.` });
        Object.assign(copy, { entries: [], away: true, freeMinutes: 0 });
      } else if (start > d.start || end < d.end) {
        // Lo de después de la hora de fin (lo que se puede hacer tarde) queda para el que sigue ahí.
        const keep = copy.entries.filter((e) => e.start >= start && (end >= d.end || e.end <= end));
        for (const e of copy.entries.filter((x) => mine(x) && !keep.includes(x)))
          left.push({ r: (e as Visit).r, reason: `El grupo va el ${dayName(d.day)} de ${fmt(e.start)} a ${fmt(e.end)} y a esa hora no estás.` });
        Object.assign(copy, { entries: keep, start, end });
      }
      if (copy.night && !w?.night) {
        if (mine(copy.night)) left.push({ r: copy.night.r, reason: `Es la noche del ${dayName(d.day)} y esa noche no estás.` });
        copy.night = null;
      }
      return copy;
    });
    plans.set(m, { days, left, added: 0 });
  }

  // 2) Los subgrupos, en paralelo. Lo que no tuvo quórum se agenda de a "divisiones": un rato en que el grupo se separa
  // y cada uno tiene algo para hacer. Se prueban combinaciones de hasta tres planes a la vez; nadie va a algo que votó
  // que no, los que les daba igual se pueden sumar, y dejar a alguien mirando el techo mientras otros pasean cuesta caro.
  const candidates = results.cards
    .filter((r) => !inGeneral.has(r.card.id) && decisions[r.card.id]?.status !== "nofue" && r.likers.some((m) => plans.has(m)))
    .sort((a, b) => b.musts.length - a.musts.length || b.likes - a.likes || b.score - a.score || a.card.name.localeCompare(b.card.name))
    .map((r) => toItem(r, false, decisions[r.card.id]?.variant ?? r.topVariant));
  const used = new Set<string>();
  const likes = (m: string, r: CardResult) => r.likers.includes(m);
  const pref = (m: string, r: CardResult) => (r.musts.includes(m) ? 100 : likes(m, r) ? 60 : 12);

  // Un plan posible: qué, a qué hora y quiénes llegan (con cuánto desvío cada uno). old: ya está agendado y alguien se puede sumar.
  type Option = { it: Item; start: number; end: number; who: Map<string, number>; old?: string[] };
  type Pick = { o: Option; who: string[] };
  const dayOf = (m: string, di: number) => plans.get(m)!.days[di];
  const isFar = (it: Item) => distance(base, it.pos) > FAR;
  const goesThere = (d: ItineraryDay, it: Item) => d.entries.some((e) => e.kind === "visita" && e.r.card.zone === it.r.card.zone);
  const sleepsHere = (m: string, di: number) => (general.days[di].day.people ? !!general.days[di].day.people![m]?.night : true);
  const mineAt = (m: string, di: number) => [...dayOf(m, di).entries, ...(dayOf(m, di).night ? [dayOf(m, di).night!] : [])];

  // Desde cuándo puede estar esa persona en un plan de la noche, y cuánto viaja.
  const nightReady = (m: string, di: number, it: Item) => {
    const d = dayOf(m, di);
    return { ready: nightAfter(it, general.days[di].day, d.entries), detour: travel(lastPos(d, base), it.pos).minutes };
  };

  const optionsFor = (di: number): Option[] => {
    const gd = general.days[di];
    const raw: { it: Item; gaps: Map<string, Gap[]>; starts: Set<number> }[] = [];
    const out: Option[] = [];
    for (const it of candidates) {
      if (used.has(it.r.card.id) || it.fullDay || !canDo(it, gd.day.weekday)) continue;
      const able = members.filter((m) => !it.r.against?.includes(m) && (!isFar(it) || goesThere(dayOf(m, di), it)));
      if (it.night) {
        const lateBack = gd.entries.some((e) => e.kind === "visita" && e.fullDay && e.end > nightStart(it, gd.day) - NIGHT_GAP);
        if (lateBack || !nightFits(it, gd.day, base)) continue;
        const ns = nightStart(it, gd.day);
        const fixed = slotFor(it, gd.day.weekday) != null;
        const free = able.filter((m) => !dayOf(m, di).night && sleepsHere(m, di)).map((m) => ({ m, ...nightReady(m, di, it) }));
        for (const s of new Set([ns, ...(fixed ? [] : free.map((x) => Math.max(ns, x.ready)))])) {
          if (s > NIGHT_LATEST && s > ns) continue;
          if (!nightFits(it, gd.day, base, s)) continue;
          out.push({ it, start: s, end: s + it.minutes, who: new Map(free.filter((x) => x.ready <= s).map((x) => [x.m, x.detour])) });
        }
        continue;
      }
      const gaps = new Map(able.map((m) => [m, gapsFor(dayOf(m, di), it, base, sunset)]));
      raw.push({ it, gaps, starts: new Set([...gaps.values()].flatMap((g) => g.map((x) => x.lo))) });
    }
    // Cada cosa se prueba a su primera hora posible y también a la de las demás, para que arranquen juntas.
    const all = new Set([...raw.flatMap((x) => [...x.starts]), ...members.flatMap((m) => mineAt(m, di).filter((e) => e.kind === "visita" && e.personal).map((e) => e.start))]);
    for (const { it, gaps } of raw)
      for (const s of all) {
        const who = new Map<string, number>();
        for (const [m, list] of gaps) {
          const g = list.find((x) => x.lo <= s && s <= x.hi);
          if (g) who.set(m, g.detour);
        }
        if (who.size) out.push({ it, start: s, end: s + it.minutes, who });
      }
    // Sumarse a un plan de subgrupo que ya está.
    const seen = new Set<string>();
    for (const m of members)
      for (const e of mineAt(m, di)) {
        if (e.kind !== "visita" || !e.personal || seen.has(e.r.card.id)) continue;
        seen.add(e.r.card.id);
        const it = candidates.find((x) => x.r.card.id === e.r.card.id)!;
        const old = [m, ...e.personal];
        const who = new Map<string, number>();
        for (const x of members) {
          if (old.includes(x) || it.r.against?.includes(x)) continue;
          if (it.night) {
            const n = nightReady(x, di, it);
            if (!dayOf(x, di).night && sleepsHere(x, di) && n.ready <= e.start) who.set(x, n.detour);
          } else {
            const g = gapsFor(dayOf(x, di), it, base, sunset).find((y) => y.lo <= e.start && e.start <= y.hi);
            if (g) who.set(x, g.detour);
          }
        }
        if (who.size) out.push({ it, start: e.start, end: e.end, who, old });
      }
    return out;
  };

  // Cuánto rato queda alguien sin nada mientras otros hacen un plan de subgrupo, con lo que ya hay más lo que se agregaría.
  // Quien ya tuvo su plan en ese mismo rato y terminó antes pesa menos: puede seguir paseando o volverse.
  const idleCost = (di: number, picks: Pick[]) => {
    const gd = general.days[di];
    const anchors = [...gd.entries.map((e) => e.start), ...(gd.night ? [gd.night.start] : [])];
    const segment = (t: number) => anchors.filter((a) => a <= t).length;
    const people = members.map((m) => {
      const d = dayOf(m, di);
      const busy = mineAt(m, di).map((e) => ({ s: e.start - (e.kind === "visita" ? (e.travel?.minutes ?? 0) : 0), from: e.start, e: e.end, sub: e.kind === "visita" && !!e.personal }));
      for (const p of picks) if (p.who.includes(m)) busy.push({ s: p.o.start - AIR, from: p.o.start, e: p.o.end, sub: true });
      return { busy, here: (t: number) => (t < d.end || gd.day.no_night ? !d.away && t >= d.start && t < d.end : sleepsHere(m, di)) };
    });
    const waits = new Map<string, number>();
    const subs = people.flatMap((p) => p.busy.filter((b) => b.sub));
    if (!subs.length) return 0;
    for (let t = Math.min(...subs.map((b) => b.from)); t < Math.max(...subs.map((b) => b.e)); t += GRID) {
      if (!subs.some((b) => b.from <= t && t < b.e)) continue;
      people.forEach((p, i) => {
        if (!p.here(t) || p.busy.some((b) => b.s <= t && t < b.e)) return;
        const k = `${i}|${segment(t)}`;
        waits.set(k, (waits.get(k) ?? 0) + GRID);
      });
    }
    let cost = 0;
    for (const [k, minutes] of waits) {
      const [i, seg] = k.split("|").map(Number);
      const had = people[i].busy.some((b) => b.sub && segment(b.from) === seg);
      cost += had ? Math.min(40, Math.max(0, minutes - 30) * 0.35) : 30 + Math.min(150, minutes);
    }
    return cost;
  };

  // Reparte a la gente entre esos planes: cada uno al que más quiere, sin que nadie vaya solo (salvo a su imperdible).
  const assign = (options: Option[]): Pick[] | null => {
    const groups = options.map((): string[] => []);
    const choices = (m: string, from: number[]) =>
      from.filter((i) => options[i].who.has(m)).sort((a, b) => pref(m, options[b].it.r) - options[b].who.get(m)! * 0.3 - (pref(m, options[a].it.r) - options[a].who.get(m)! * 0.3));
    const all = options.map((_, i) => i);
    for (const m of members) {
      const [c] = choices(m, all);
      if (c !== undefined) groups[c].push(m);
    }
    const alone = (i: number) => !options[i].old && groups[i].length === 1 && !options[i].it.r.musts.includes(groups[i][0]);
    for (const i of all) {
      if (!alone(i)) continue;
      // Uno solo: se le suma alguien a quien le dé igual dónde ir, si el otro plan no se queda corto.
      const from = all.find((j) => j !== i && groups[j].length > 2 && groups[j].some((m) => options[i].who.has(m) && pref(m, options[i].it.r) >= pref(m, options[j].it.r)));
      if (from === undefined) return null;
      const m = groups[from].find((x) => options[i].who.has(x) && pref(x, options[i].it.r) >= pref(x, options[from].it.r))!;
      groups[from] = groups[from].filter((x) => x !== m);
      groups[i].push(m);
    }
    // Todos los planes tienen que tener gente, y alguien que lo haya votado.
    if (all.some((i) => !groups[i].length || (!options[i].old && !groups[i].some((m) => likes(m, options[i].it.r))))) return null;
    return all.map((i) => ({ o: options[i], who: groups[i] }));
  };

  const firm = (p: Pick) => !p.o.old && (p.who.filter((m) => likes(m, p.o.it.r)).length >= 2 || p.who.some((m) => p.o.it.r.musts.includes(m)));
  const gainOf = (di: number, options: Option[], idleNow: number): { picks: Pick[]; gain: number; idle: number } | null => {
    const picks = assign(options);
    if (!picks) return null;
    let gain = 0;
    for (const p of picks) {
      for (const m of p.who) gain += pref(m, p.o.it.r) - p.o.who.get(m)! * 0.5;
      if (!p.o.old && p.who.length === 1) gain -= 30;
      // Lo de afuera, mejor con luz.
      if (p.o.it.outdoor) gain -= Math.max(0, p.o.end - (sunset + 30)) * 0.05;
    }
    const idle = idleCost(di, picks) - idleNow;
    // O lo quieren al menos dos (o es el imperdible de alguien), o sirve para que otro subgrupo no se quede sin nada.
    if (!picks.some(firm) && idle > -30) return null;
    return { picks, gain: gain - idle, idle };
  };

  type Split = { di: number; picks: Pick[]; gain: number };
  const bestSplit = (di: number): Split | null => {
    const options = optionsFor(di);
    const idleNow = idleCost(di, []);
    let best: Split | null = null;
    const consider = (list: Option[]) => {
      const x = gainOf(di, list, idleNow);
      if (x && x.gain > 0 && (!best || x.gain > best.gain + 0.01)) best = { di, picks: x.picks, gain: x.gain };
      return x;
    };
    // De a uno primero: los que más suman (sin mirar todavía quién queda sin nada) son de los que se parte.
    const singles = options
      .map((o) => ({ o, x: consider([o]) ?? null, want: [...o.who.keys()].reduce((sum, m) => sum + (likes(m, o.it.r) ? pref(m, o.it.r) : 0), 0) }))
      .sort((a, b) => b.want - a.want)
      .slice(0, 40);
    for (const { o } of singles) {
      let pair: { list: Option[]; gain: number } | null = null;
      for (const b of options) {
        if (b.it === o.it || b.start >= o.end || o.start >= b.end) continue;
        const x = consider([o, b]);
        if (x && (!pair || x.gain > (pair as { gain: number }).gain)) pair = { list: [o, b], gain: x.gain };
      }
      const two = pair as { list: Option[] } | null;
      if (!two) continue;
      for (const c of options) if (two.list.every((y) => y.it !== c.it && c.start < y.end && y.start < c.end)) consider([...two.list, c]);
    }
    return best;
  };

  const apply = ({ di, picks }: Split) => {
    for (const { o, who } of picks) {
      const group = [...(o.old ?? []), ...who];
      used.add(o.it.r.card.id);
      for (const m of who) {
        const d = dayOf(m, di);
        let v: Visit;
        if (o.it.night) {
          const t = travel(lastPos(d, base), o.it.pos);
          v = { kind: "visita", r: o.it.r, variant: o.it.variant, variantLabel: o.it.variantLabel, start: o.start, end: o.end, travel: t.minutes ? t : null };
          d.night = v;
        } else {
          const g = gapsFor(d, o.it, base, sunset).find((x) => x.lo <= o.start && o.start <= x.hi)!;
          v = insertAt(d, o.it, g.index, o.start, base);
        }
        v.personal = [];
        if (!likes(m, o.it.r)) v.joined = true;
        plans.get(m)!.added++;
      }
      for (const m of group) for (const e of mineAt(m, di)) if (e.kind === "visita" && e.personal && e.r.card.id === o.it.r.card.id) e.personal = members.filter((x) => x !== m && group.includes(x));
    }
  };

  // Siempre la división que más suma, entre todos los días, hasta que ninguna convenga.
  const next = general.days.map((_, di) => bestSplit(di));
  for (let round = 0; round < 60; round++) {
    const win = next.filter((x): x is Split => !!x).sort((a, b) => b.gain - a.gain)[0];
    if (!win) break;
    apply(win);
    const gone = new Set(win.picks.map((p) => p.o.it.r.card.id));
    next.forEach((x, di) => {
      if (di === win.di || x?.picks.some((p) => gone.has(p.o.it.r.card.id))) next[di] = bestSplit(di);
    });
  }

  // Qué pasó con lo que votó cada uno y no va a hacer.
  for (const it of candidates) {
    const r = it.r;
    const fans = r.likers.filter((m) => plans.has(m));
    const at = general.days.findIndex((_, di) => members.some((m) => mineAt(m, di).some((e) => e.kind === "visita" && e.personal && e.r.card.id === r.card.id)));
    if (at >= 0) {
      const going = members.filter((m) => mineAt(m, at).some((e) => e.kind === "visita" && e.r.card.id === r.card.id));
      const start = mineAt(going[0], at).find((e) => e.kind === "visita" && e.r.card.id === r.card.id)!.start;
      const when = `el ${dayName(general.days[at].day)} a las ${fmt(start)}`;
      for (const m of fans.filter((x) => !going.includes(x)))
        plans.get(m)!.left.push({ r, reason: `${joinEs(going)} ${going.length > 1 ? "van" : "va"} ${when}; ${dayOf(m, at).away ? "a esa hora no estás" : "a esa hora tenés otra cosa del plan"}.` });
      continue;
    }
    if (groupLeft.has(r.card.id)) continue; // ya figura en lo del grupo que no entró
    if (fans.length < 2 && !r.musts.length) continue;
    // ¿Había lugar, pero era dejando a los demás sin nada?
    let stranded: string[] | null = null;
    if (!it.fullDay)
      general.days.forEach((_, di) => {
        if (stranded) return;
        for (const o of optionsFor(di)) {
          if (o.it !== it || o.old) continue;
          const who = fans.filter((m) => o.who.has(m));
          if (who.length < 2 && !who.some((m) => r.musts.includes(m))) continue;
          const rest = members.filter((m) => !who.includes(m) && !dayOf(m, di).away && !mineAt(m, di).some((e) => e.start < o.end && o.start < e.end));
          if (rest.length) return void (stranded = rest);
        }
      });
    const reason = it.fullDay
      ? "Es de día entero y los días ya están armados con lo del grupo."
      : !general.days.some((d) => canDo(it, d.day.weekday))
        ? notOpen(it)
        : stranded
          ? `Había un rato, pero ${joinEs(stranded)} ${(stranded as string[]).length > 1 ? "se quedaban" : "se quedaba"} sin nada para hacer mientras tanto.`
          : isFar(it)
            ? "Queda lejos y el grupo no va para ese lado ningún día."
            : fans.length >= 2
              ? `No quedó un rato en que puedan ir juntos al menos dos de los que lo votaron (${joinEs(fans)}).`
              : noRoom(it);
    for (const m of fans) plans.get(m)!.left.push({ r, reason });
  }

  // 3) Cierre: tiempo libre y costo de cada uno.
  return Object.fromEntries(
    members.map((m) => {
      const p = plans.get(m)!;
      let cost = 0;
      for (const d of p.days) {
        if (d.night) d.night.travel = toNight(d, base);
        const whole = d.entries.find((e): e is Visit => e.kind === "visita" && !!e.fullDay);
        d.freeMinutes = d.away ? 0 : whole ? Math.max(0, d.end - whole.end) : freeOf(d);
        for (const e of [...d.entries, ...(d.night ? [d.night] : [])]) if (e.kind === "visita") cost += toItem(e.r, false, e.variant).cost;
      }
      const does = new Set(p.days.flatMap((_, di) => mineAt(m, di)).flatMap((e) => (e.kind === "visita" ? [e.r.card.id] : [])));
      const leftovers = general.leftovers.filter((l) => !does.has(l.r.card.id)); // lo que no entró para el grupo, pero sí en un plan de subgrupo
      return [m, { ...general, person: m, days: p.days, leftovers, mineLeftovers: p.left, cost, extras: p.added }];
    }),
  );
}

// Los ratos del día en que hay planes de subgrupo, juntando los que se superponen.
function splitsOf(general: Itinerary, people: Record<string, Itinerary>, di: number): Split[] {
  const members = Object.keys(people);
  const day = general.days[di].day;
  const all = new Map<string, Split["plans"][number]>();
  for (const m of members) {
    const d = people[m].days[di];
    for (const e of [...d.entries, ...(d.night ? [d.night] : [])]) {
      if (e.kind !== "visita" || !e.personal) continue;
      const key = `${e.r.card.id}|${e.start}`;
      if (!all.has(key)) all.set(key, { v: { ...e, personal: undefined, joined: undefined, travel: null }, who: [], night: e === d.night });
      all.get(key)!.who.push(m);
    }
  }
  const out: Split[] = [];
  for (const p of [...all.values()].sort((a, b) => a.v.start - b.v.start || b.who.length - a.who.length)) {
    const last = out[out.length - 1];
    if (last && p.v.start < last.end) {
      last.plans.push(p);
      last.end = Math.max(last.end, p.v.end);
    } else out.push({ start: p.v.start, end: p.v.end, plans: [p], free: [] });
  }
  for (const s of out)
    s.free = members.filter((m) => {
      if (s.plans.some((p) => p.who.includes(m))) return false;
      const d = people[m].days[di];
      const here = s.start < d.end ? !d.away && s.start >= d.start : day.people ? !!day.people[m]?.night : true;
      return here && ![...d.entries, ...(d.night ? [d.night] : [])].some((e) => e.start < s.end && s.start < e.end);
    });
  return out;
}

// Qué tan mal le cierra un plan a cada persona, en minutos: lo que votó y no va a hacer, los ratos que pasa sin nada
// mientras otros hacen algo, y la mitad de lo que viaja.
function strain({ general, people }: { general: Itinerary; people: Record<string, Itinerary> }, results: Results, base: [number, number]) {
  const core = new Set([...visitIds(general), ...general.leftovers.map((l) => l.r.card.id)]);
  let sum = 0;
  for (const [m, plan] of Object.entries(people)) {
    const does = visitIds(plan);
    for (const r of results.cards) {
      if (!r.likers.includes(m) || does.has(r.card.id)) continue;
      // Lo que votaron todos tiene que estar, y lo que tiene hora fija (un partido) no tiene otro momento.
      sum += (core.has(r.card.id) ? (r.category === "total" ? 400 : 100) : 40) + (r.musts.includes(m) ? 150 : 0) + (core.has(r.card.id) && r.card.slots.length ? 500 : 0);
    }
    plan.days.forEach((d, i) => {
      sum += travelTotal(d, base) / 2;
      sum += idleMinutes(d, m, general.days[i]);
      for (const e of d.entries) {
        // El walking tour, a la mañana; y el almuerzo, a una hora de almorzar.
        if (e.kind === "almuerzo") sum += Math.max(0, e.start - LUNCH_LATEST) / 2;
        else if (isIntroCard(e.r)) sum += Math.max(0, e.start - 11 * 60);
      }
    });
  }
  return sum;
}

// Cuántos minutos pasa esa persona sin nada mientras otros están en un plan de subgrupo.
function idleMinutes(d: ItineraryDay, m: string, general: ItineraryDay) {
  const mine = [...d.entries, ...(d.night ? [d.night] : [])];
  let idle = 0;
  for (const s of general.splits ?? []) {
    const here = s.start < d.end ? !d.away && s.start >= d.start : general.day.people ? !!general.day.people[m]?.night : true;
    if (!here) continue;
    for (let t = s.start; t < s.end; t += GRID) if (s.plans.some((p) => p.v.start <= t && t < p.v.end) && !mine.some((e) => e.start - AIR <= t && t < e.end)) idle += GRID;
  }
  return idle;
}

// Todo junto: el general, el de cada uno y en qué momentos se separan. De los planes posibles, el que mejor les cierra a todos.
export function buildAll(results: Results, city: City, decisions: Record<string, Decision>, zoneNames: Record<string, string>, members: string[]) {
  const base: [number, number] = [city.base.lat, city.base.lng];
  return groupPlans(results, city, decisions, zoneNames)
    .map((plan) => {
      const people = personalizeAll(plan, results, city, decisions, members);
      const general: Itinerary = { ...plan, days: plan.days.map((d, i) => ({ ...d, splits: splitsOf(plan, people, i) })) };
      return { all: { general, people }, strain: strain({ general, people }, results, base) };
    })
    .reduce((a, b) => (b.strain < a.strain - 0.5 ? b : a)).all;
}

// A qué hora salir del alojamiento para llegar a lo primero del día, de a 5 minutos. null si arrancan comiendo o recién llegan.
export function leaveAt(d: ItineraryDay, base: [number, number]): { at: number; travel: Travel } | null {
  const first = d.entries[0];
  if (d.day.kind === "llegada" || first?.kind !== "visita" || first.fullDay) return null;
  const t = rawTravel(base, posOf(first, base));
  return { at: Math.floor((first.start - t.minutes) / 5) * 5, travel: t };
}

// ---------- Itinerario guardado ----------

export type SavedItinerary = {
  generatedAt: string;
  by: string | null;
  inputs: string; // con qué votos y mesa se generó, para avisar si cambiaron
  general: Itinerary;
  people: Record<string, Itinerary>;
};

// Cambia cuando cambia la forma de armar el itinerario, para que lo guardado con la anterior avise que quedó viejo.
const RULES = 4;

// Resumen de lo que usa el itinerario (votos, mesa, los días del viaje y las reglas): si cambia, el guardado quedó viejo.
export function inputsKey(results: Results, decisions: Record<string, Decision>, city?: City) {
  const cards = results.cards.map((r) => `${r.card.id}:${r.score}:${r.likers.join(",")}:${r.topVariant ?? ""}`).sort();
  const dec = Object.entries(decisions)
    .map(([id, d]) => `${id}:${d.status}:${d.variant ?? ""}`)
    .sort();
  const days = city?.days.map((d) => [d.date, d.from, d.to, d.limit, !!d.no_night, d.present, d.people, d.sleep]);
  return JSON.stringify(days ? [cards, dec, days, RULES] : [cards, dec, RULES]);
}

// ---------- Pasar por el alojamiento antes de la noche, y la vuelta ----------
// Si entre lo último del día y el plan de la noche hay más de 2 horas, se vuelve al alojamiento y se sale de nuevo.
export const NIGHT_BREAK = 120;
const NIGHT_REST = 45; // ...y solo si quedan al menos 45 minutos para estar ahí

const lastEndOf = (d: ItineraryDay) => d.entries.reduce((m, e) => Math.max(m, e.end), d.start);
// En el del grupo: si entre lo último que hacen todos y la noche se dividen, cada subgrupo llega por su lado.
const splitBefore = (d: ItineraryDay) => !!d.night && !!d.splits?.some((s) => s.end > lastEndOf(d) && s.start < d.night!.start);

export type NightBreak = { backAt: number; back: Travel; leaveAt: number; go: Travel };

export function nightBreak(d: ItineraryDay, base: [number, number]): NightBreak | null {
  if (!d.night || splitBefore(d)) return null;
  const from = lastStop(d.entries);
  const lastEnd = lastEndOf(d);
  if (!from || d.night.start - lastEnd <= NIGHT_BREAK) return null;
  const home = homeOf(d.day, base);
  // Para mostrar se usa el tiempo real aunque sea corto (acá sí importa a qué hora salir).
  const back = rawTravel(from, home);
  const go = rawTravel(home, posOf(d.night, home));
  // Si entre ir y volver casi no queda rato en el alojamiento (lo de la noche es lejos), se va directo.
  if (d.night.start - lastEnd - back.minutes - go.minutes < NIGHT_REST) return null;
  return { backAt: lastEnd, back, leaveAt: d.night.start - Math.max(go.minutes, 5), go };
}

// Sin pasar por el alojamiento: a qué hora salir de lo último del día para llegar a lo de la noche, si no es ahí nomás.
export function nightGo(d: ItineraryDay, base: [number, number]): { leaveAt: number; go: Travel } | null {
  if (!d.night || splitBefore(d) || nightBreak(d, base)) return null;
  if (d.entries.some((e) => e.kind === "visita" && e.fullDay)) return null;
  const from = lastStop(d.entries);
  const go = travel(from ?? base, posOf(d.night, base));
  return go.minutes ? { leaveAt: Math.max(from ? lastEndOf(d) : 0, d.night.start - go.minutes), go } : null;
}

// Al final del día siempre se vuelve al alojamiento: desde lo de la noche, o desde la última parada.
export function dayEnd(d: ItineraryDay, base: [number, number]): { at: number; back: Travel } | null {
  const from = d.night ? posOf(d.night, base) : lastStop(d.entries);
  // Una excursión de día entero ya trae su vuelta.
  if (!from || (!d.night && d.entries.some((e) => e.kind === "visita" && e.fullDay))) return null;
  const at = d.night ? d.night.end : lastEndOf(d);
  // Si terminan divididos, cada subgrupo vuelve a su hora.
  if (d.splits?.some((s) => s.end > at)) return null;
  return { at, back: rawTravel(from, homeOf(d.day, base)) };
}

// Cuánto se viaja en todo el día, de puerta a puerta.
export function travelTotal(d: ItineraryDay, base: [number, number]): number {
  const stops = d.entries.filter((e): e is Visit => e.kind === "visita");
  if ((!stops.length && !d.night) || stops.some((v) => v.fullDay)) return 0;
  const home = homeOf(d.day, base);
  const path = [base, ...stops.map((v) => posOf(v, base)), ...(nightBreak(d, base) ? [home] : []), ...(d.night ? [posOf(d.night, base)] : []), home];
  return path.slice(1).reduce((sum, p, i) => sum + rawTravel(path[i], p).minutes, 0);
}
