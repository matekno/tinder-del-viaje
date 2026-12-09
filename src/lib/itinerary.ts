// Arma el itinerario día por día con lo que tuvo quórum, respetando horarios, días de apertura y distancias.
// Es determinístico: con los mismos votos y la misma mesa sale siempre lo mismo.
import { distance } from "./geo";
import { effective } from "./results";
import type { CardResult, City, CityDay, Decision, Hours, Results, Weekday } from "./types";
import { daysEs, joinEs, minutesLabel } from "./ui";

export const DAY_START = 9 * 60;
export const DAY_END = 19 * 60;
const LUNCH_MIN = 60;
const LUNCH_FROM = 12 * 60 + 30;
const LUNCH_LATEST = 14 * 60;
const FAR = 15000; // más lejos que esto desde el alojamiento es excursión: todo lo de esa zona va el mismo día
const FULL_DAY_MAX = 12 * 60;
const ABSENT_KM = 6; // cada persona que lo votó y ese día no está pesa como 6 km de desvío
const MIN_STAY = 120; // con menos de dos horas en común con el grupo, ese día no se cuenta a esa persona

export type Travel = { minutes: number; mode: "caminando" | "transporte" | "tren"; meters: number };

export type Visit = {
  kind: "visita";
  r: CardResult;
  variant: string | null;
  variantLabel: string | null;
  start: number;
  end: number;
  travel: Travel | null;
  lunch?: boolean; // un mercado al mediodía cuenta como almuerzo
  custom?: number; // duración puesta a mano (minutos)
  warn?: string; // al editar a mano: qué no cierra (cierra antes, ese día no abre, se llega tarde)
  fullDay?: boolean;
  personal?: string[]; // en el itinerario de una persona: lo que no tuvo quórum, con quiénes más va
  mine?: string; // en el itinerario de una persona: la opción que eligió, si no es la del grupo
};
export type Lunch = { kind: "almuerzo"; start: number; end: number; near: string | null };
export type Entry = Visit | Lunch;

export type ItineraryDay = {
  day: CityDay;
  start: number;
  end: number;
  entries: Entry[];
  night: Visit | null;
  freeMinutes: number;
  back: Travel | null; // la vuelta al alojamiento, si el día termina lejos
  away?: boolean; // en el itinerario de una persona: ese día no está para el plan del grupo
};

export type Itinerary = {
  person: string | null;
  edited?: boolean; // alguien lo cambió a mano
  source: "mesa" | "votos";
  days: ItineraryDay[];
  leftovers: { r: CardResult; reason: string }[];
  mineLeftovers: { r: CardResult; reason: string }[]; // en el de cada uno: lo suyo que no entró
  cost: number;
  core: number;
  coreScheduled: number;
  extras: number;
};

type Item = {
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

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const v = h * 60 + (m || 0);
  return v === 0 ? 24 * 60 : v;
};

export function fmt(min: number) {
  const h = Math.floor(min / 60) % 24;
  const m = Math.round(min % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const MIN_TRAVEL = 20; // los traslados de hasta 20 minutos no se muestran ni se cuentan

function rawTravel(d: number): Travel {
  if (d <= 1500) return { minutes: Math.round((d * 1.3) / 80), mode: "caminando", meters: d };
  if (d <= 15000) return { minutes: Math.round(10 + (d * 1.3) / 400), mode: "transporte", meters: d };
  return { minutes: Math.round(20 + d / 1000), mode: "tren", meters: d };
}

export function travel(a: [number, number], b: [number, number]): Travel {
  const t = rawTravel(distance(a, b));
  return t.minutes <= MIN_TRAVEL ? { ...t, minutes: 0 } : t;
}

function window(day: CityDay): [number, number] {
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

function opening(it: Item, wd: Weekday): [number, number] | null {
  if (it.closed.includes(wd)) return null;
  if (it.only.length && !it.only.includes(wd)) return null;
  const h = it.hours;
  if (!h) return [0, 24 * 60];
  const span = h[wd] ?? h.default;
  return [toMin(span[0]), toMin(span[1])];
}

// Si tiene horarios fijos (un show, un cambio de guardia), el turno de ese día.
function slotFor(it: Item, wd: Weekday): number | null | undefined {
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

// A qué hora arranca lo de la noche: a su hora fija si tiene (un partido con entrada a las 19:15), si no a las 20.
function nightStart(it: Item, day: CityDay) {
  const slot = slotFor(it, day.weekday);
  return slot != null ? slot : DAY_END + 60;
}

// El plan de noche tiene que terminar antes de la hora de irse (con media hora de gracia).
function nightFits(it: Item, day: CityDay) {
  return !day.no_night && (!day.limit || nightStart(it, day) + it.minutes <= toMin(day.limit) + 30);
}

function toItem(r: CardResult, core: boolean, variant: string | null): Item {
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

type Sim = { entries: Entry[]; dropped: Item[]; end: number; pos: [number, number] };

// Agenda un día en un orden dado: cada cosa a la hora más temprana en que se puede, con el almuerzo en el medio.
function runOrder(order: Item[], day: CityDay, base: [number, number], sunset: number): Sim & { cost: number } {
  const [from, to] = window(day);
  const late = lateEnd(day);
  const wd = day.weekday;
  let now = from;
  let pos = base;
  // A la hora de inicio ya se está en el primer lugar: la ida desde el alojamiento no cuenta.
  // El día que llegan sí: recién a esa hora están instalados y salen a pasear.
  let visited = day.kind === "llegada";
  const hasLunch = from <= LUNCH_FROM && to >= LUNCH_LATEST + LUNCH_MIN;
  let lunchDone = !hasLunch;
  const entries: Entry[] = [];
  const dropped: Item[] = [];
  let lastName: string | null = null;
  let cost = 0;

  const lunchNow = () => {
    const s = Math.max(now, LUNCH_FROM - 30);
    entries.push({ kind: "almuerzo", start: s, end: s + LUNCH_MIN, near: lastName });
    now = s + LUNCH_MIN;
    lunchDone = true;
  };
  const place = (it: Item) => {
    const open = opening(it, wd);
    if (!open) return null;
    const t = travel(pos, it.pos);
    const arrive = visited ? now + t.minutes : now;
    const slot = slotFor(it, wd);
    if (slot !== undefined && slot !== null && arrive > slot) return null;
    let start = slot ?? Math.max(arrive, open[0]);
    if (it.r.card.time_pref === "atardecer") start = Math.max(start, Math.min(sunset - it.minutes, open[1] - it.minutes, to - it.minutes));
    const end = start + it.minutes;
    // Los parques, con luz: hasta media hora después del atardecer.
    const limit = it.r.card.category === "parque" ? Math.min(to, sunset + 30) : late && canGoLate(it) ? late : to;
    if (end > Math.min(open[1], limit)) return null;
    return { t, arrive, start, end };
  };

  for (const it of order) {
    if (!lunchDone && now >= LUNCH_FROM) lunchNow();
    let p = place(it);
    if (!p) {
      dropped.push(it);
      continue;
    }
    let asLunch = false;
    if (!lunchDone && p.start < LUNCH_LATEST && p.end > LUNCH_FROM) {
      const long = it.minutes >= 240;
      if (it.r.card.category === "mercado" || (long && p.start <= LUNCH_FROM && p.end >= LUNCH_LATEST)) asLunch = true;
      else if (p.end > LUNCH_LATEST + 30) {
        // Se cruzaría el almuerzo: se come antes (si ya es hora) o queda para tarde.
        if (now >= LUNCH_FROM - 75) {
          lunchNow();
          p = place(it);
          if (!p) {
            dropped.push(it);
            continue;
          }
        } else cost += 90;
      }
    }
    if (asLunch) lunchDone = true;
    entries.push({ kind: "visita", r: it.r, variant: it.variant, variantLabel: it.variantLabel, start: p.start, end: p.end, travel: p.t.minutes ? p.t : null, lunch: asLunch || undefined });
    // Para ordenar se usa el traslado real aunque sea corto (no se muestra ni se cuenta en el horario).
    // Además pesa la distancia: evita ir y volver cruzando la ciudad aunque el metro tarde parecido.
    const meters = distance(pos, it.pos);
    cost += rawTravel(meters).minutes + (meters / 1000) * 4 + (p.start - p.arrive) * 0.5;
    // "Mejor de mañana" es una preferencia suave: no justifica un zigzag.
    if (it.r.card.time_pref === "manana") cost += Math.max(0, p.start - 11 * 60) * 0.05;
    // De día, lo de afuera; los lugares cerrados que abren tarde, mejor a la noche.
    if (it.outdoor) cost += Math.max(0, p.end - to) * 0.05 + Math.max(0, p.end - (sunset + 30)) * 0.1;
    else if (it.hours && toMin((it.hours[wd] ?? it.hours.default)[1]) > to) cost += Math.max(0, sunset - p.start) * 0.03;
    now = p.end;
    pos = it.pos;
    visited = true;
    lastName = it.r.card.name;
  }
  if (!lunchDone) {
    if (now <= LUNCH_LATEST + 30 && Math.max(now, LUNCH_FROM - 30) + LUNCH_MIN <= to) lunchNow();
    else cost += 120;
  }
  // Si algo tiene que quedar afuera, que sea lo menos votado.
  // Lo que tiene hora fija ese día (un partido, un show) no se puede pasar a otro: pesa mucho más.
  for (const x of dropped)
    cost += (x.pinned ? 50000 : x.core ? 10000 : 3000) + Math.max(0, x.r.score) * 150 + x.r.musts.length * 400 + (slotFor(x, wd) != null ? 25000 : 0);
  return { entries, dropped, end: now, pos, cost };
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
  const go = (it: Item) => rawTravel(distance(pos, it.pos)).minutes;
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
        return end + extra + rawTravel(distance(x.pos, target.pos)).minutes <= deadline;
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
function simulate(items: Item[], day: CityDay, base: [number, number], sunset: number): Sim {
  if (!items.length) return runOrder([], day, base, sunset);
  let best: (Sim & { cost: number }) | null = null;
  const consider = (order: Item[]) => {
    const s = runOrder(order, day, base, sunset);
    if (!best || s.cost < best.cost) best = s;
  };
  if (items.length <= 6) for (const o of permutations(items)) consider(o);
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
    let seed = 1234567;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let k = 0; k < 400; k++) {
      const o = [...items];
      for (let i = o.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [o[i], o[j]] = [o[j], o[i]];
      }
      consider(o);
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

function capacity(day: CityDay) {
  const [from, to] = window(day);
  const lunch = from <= LUNCH_FROM && to >= LUNCH_LATEST + LUNCH_MIN ? LUNCH_MIN : 0;
  return to - from - lunch;
}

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
export function buildItinerary(results: Results, city: City, decisions: Record<string, Decision>, zoneNames: Record<string, string> = {}): Itinerary {
  const reserved = new Map<string, string>();
  let best = assemble(results, city, decisions, zoneNames, reserved);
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
      const trial = assemble(results, city, decisions, zoneNames, new Map([...reserved, [it.r.card.id, d.date]]));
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
  // Con los días de excursión ya decididos, la pasada final acomoda mejor los días en que falta alguien.
  if (city.days.some((d) => d.people)) best = assemble(results, city, decisions, zoneNames, reserved, true);
  const scheduled = visitIds(best);
  return { ...best, leftovers: [...best.leftovers, ...out].filter((l) => !scheduled.has(l.r.card.id)) };
}

// Arma el itinerario con las excursiones de día entero ya decididas (reserved: carta -> fecha).
function assemble(
  results: Results,
  city: City,
  decisions: Record<string, Decision>,
  zoneNames: Record<string, string>,
  reserved: Map<string, string>,
  polish = false,
): Itinerary {
  const fill = true;
  const base: [number, number] = [city.base.lat, city.base.lng];
  const sunset = toMin(city.sunset);
  const { decided, items } = chooseItems(results, decisions);

  const days = city.days.map((day) => ({ day, items: [] as Item[], fullDay: null as Item | null, night: null as Item | null, trip: null as string | null }));
  const far = (it: Item) => distance(base, it.pos) > FAR;
  // Si la noche tiene hora fija (un partido a las 19:15), el paseo de ese día termina media hora antes.
  const dayOf = (d: { day: CityDay; night: Item | null }): CityDay => {
    if (!d.night) return d.day;
    const slot = slotFor(d.night, d.day.weekday);
    if (slot == null) return d.day;
    const [from, to] = window(d.day);
    const cap = Math.max(from + 60, Math.min(to, slot - 30));
    return { ...d.day, to: fmt(cap) };
  };
  const zoneLabel = (z: string) => (zoneNames[z] ?? z).replace(/ \(excursi[oó]n[^)]*\)/, "");
  const leftovers: { r: CardResult; reason: string }[] = [];

  // 1) Excursiones de día entero: las que se ganaron su día (ver buildItinerary).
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
  const lateBack = (x: (typeof days)[number]) => !!x.fullDay && (fullDaySpan(x.day, x.fullDay)?.[1] ?? 0) > DAY_END + 30;
  const nightOk = (it: Item, x: (typeof days)[number]) =>
    !x.night && nightFits(it, x.day) && !lateBack(x) && canDo(it, x.day.weekday) && (!far(it) || x.trip === it.r.card.zone);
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
            ? `Es de noche en ${zoneLabel(it.r.card.zone)} y no hay un día que termine allá.`
            : "Es de noche y no quedó una noche libre.",
      });
  }

  // 3) El resto se reparte por cercanía: cada cosa va al día cuyo recorrido le queda más cerca y donde entra.
  const load = (d: (typeof days)[number]) => d.items.reduce((s, x) => s + x.minutes + 10, 0);
  const center = (d: (typeof days)[number]): [number, number] =>
    d.items.length ? [d.items.reduce((s, x) => s + x.pos[0], 0) / d.items.length, d.items.reduce((s, x) => s + x.pos[1], 0) / d.items.length] : base;
  const day = items.filter((x) => !x.night && !x.fullDay);
  const unplaced: Item[] = [];
  for (const it of day.filter((x) => x.core && !far(x))) {
    let best: { d: (typeof days)[number]; cost: number } | null = null;
    for (const d of days) {
      if (d.fullDay || !canDo(it, d.day.weekday)) continue;
      const extra = opensLate(it) && lateEnd(d.day) ? lateEnd(d.day)! - window(d.day)[1] : 0;
      if (load(d) + it.minutes + 10 > capacity(d.day) + extra) continue;
      let cost = distance(center(d), it.pos) / 1000 + absent(d.day, it.r) * ABSENT_KM;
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
  const sims = new Map<(typeof days)[number], Sim>();
  const run = (d: (typeof days)[number]) => {
    const s = simulate(d.items, dayOf(d), base, sunset);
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
  const tryAdd = (it: Item) => {
    const options = days
      .filter((d) => !d.fullDay && canDo(it, d.day.weekday) && (!far(it) || d.trip === it.r.card.zone))
      .sort((a, b) => distance(center(a), it.pos) / 1000 + absent(a.day, it.r) * ABSENT_KM - (distance(center(b), it.pos) / 1000 + absent(b.day, it.r) * ABSENT_KM));
    for (const d of options) {
      d.items.push(it);
      const s = simulate(d.items, dayOf(d), base, sunset);
      if (!s.dropped.length) {
        sims.set(d, s);
        return true;
      }
      d.items.pop();
    }
    return false;
  };
  retry.sort((a, b) => b.r.score - a.r.score || b.r.musts.length - a.r.musts.length);
  const stillOut: Item[] = [];
  for (const it of retry) if (!tryAdd(it)) stillOut.push(it);

  // Cambios: si quedó afuera algo más votado, se prueba meterlo sacando lo menos votado de algún día.
  const value = (x: Item) =>
    (x.pinned ? 50000 : x.core ? 10000 : 3000) + Math.max(0, x.r.score) * 150 + x.r.musts.length * 400 + (x.r.card.slots.length ? 25000 : 0);
  for (let round = 0; round < 3; round++) {
    let changed = false;
    stillOut.sort((a, b) => value(b) - value(a));
    for (const it of [...stillOut]) {
      // Se prueba en cada día: entra sacando algo, y lo que sale se intenta pasar a otro día.
      // Solo se acepta si al final el grupo gana (lo que no se pudo reubicar vale menos que lo que entró).
      for (const d of days) {
        if (d.fullDay || !canDo(it, d.day.weekday) || (far(it) && d.trip !== it.r.card.zone)) continue;
        // Se fuerza a que entre (como si fuera fijo) para ver qué hay que sacar.
        const wasPinned = it.pinned;
        it.pinned = true;
        const s = simulate([...d.items, it], dayOf(d), base, sunset);
        it.pinned = wasPinned;
        if (s.dropped.includes(it)) continue;
        const snapshot = days.map((x) => [...x.items]); // copia: tryAdd agrega en el mismo arreglo
        const simsBefore = new Map(sims);
        d.items = [...d.items, it].filter((x) => !s.dropped.includes(x));
        sims.set(d, s);
        const lost = s.dropped.filter((x) => !tryAdd(x));
        const gain = value(it) - lost.reduce((sum, x) => sum + value(x), 0);
        if (gain > 0) {
          stillOut.splice(stillOut.indexOf(it), 1);
          stillOut.push(...lost);
          changed = true;
          break;
        }
        // No convino: se deja todo como estaba.
        days.forEach((x, i) => (x.items = snapshot[i]));
        sims.clear();
        simsBefore.forEach((v, k) => sims.set(k, v));
      }
    }
    if (!changed) break;
  }
  for (const it of stillOut) leftovers.push({ r: it.r, reason: noRoom(it) });

  // Los días en que falta alguien se arman, dentro de lo posible, con lo que esa persona no votó:
  // se intercambian cosas con los otros días mientras todo siga entrando.
  if (polish) {
    const movable = (x: Item) => !x.pinned && !far(x);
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
        const sx = simulate(nx, X.day, base, sunset);
        if (sx.dropped.length) continue;
        const sy = simulate(ny, p.Y.day, base, sunset);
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
    if (d.night && far(d.night) && !d.fullDay && !(sims.get(d)?.entries ?? []).some((e) => e.kind === "visita" && e.r.card.zone === d.night!.r.card.zone)) {
      leftovers.push({ r: d.night.r, reason: `Es de noche en ${zoneLabel(d.night.r.card.zone)} y no hay un día que termine allá.` });
      d.night = null;
    }
    const lastEnd = (sims.get(d)?.entries ?? []).reduce((m, e) => Math.max(m, e.end), 0);
    const night = d.night
      ? mk(d.night, d.night.r.card.slots.length ? nightStart(d.night, d.day) : Math.max(nightStart(d.night, d.day), lastEnd + 30), 0)
      : null;
    if (night) night.end = night.start + d.night!.minutes;
    if (d.fullDay) {
      const [start, end] = fullDaySpan(d.day, d.fullDay) ?? [from, to];
      return { day: d.day, start: from, end: to, entries: [mk(d.fullDay, start, end, { fullDay: true })], night, freeMinutes: Math.max(0, to - end), back: null };
    }
    const s = sims.get(d) ?? simulate(d.items, dayOf(d), base, sunset);
    const busy = busyMinutes(s.entries, from, to);
    const last = [...s.entries].reverse().find((e): e is Visit => e.kind === "visita");
    const backT = last && !(night && far(d.night!)) ? travel([last.r.card.lat, last.r.card.lng], base) : null;
    return { day: d.day, start: from, end: to, entries: s.entries, night, freeMinutes: Math.max(0, to - from - busy), back: backT && backT.meters > FAR ? backT : null };
  });

  const scheduled = new Set(out.flatMap((d) => [...d.entries, ...(d.night ? [d.night] : [])]).filter((e): e is Visit => e.kind === "visita").map((e) => e.r.card.id));
  const coreItems = items.filter((x) => x.core);
  const cost = items.filter((x) => scheduled.has(x.r.card.id)).reduce((s, x) => s + x.cost, 0);
  return {
    person: null,
    source: decided ? "mesa" : "votos",
    days: out,
    leftovers: leftovers.filter((l) => !scheduled.has(l.r.card.id)),
    mineLeftovers: [],
    cost,
    core: coreItems.length,
    coreScheduled: coreItems.filter((x) => scheduled.has(x.r.card.id)).length,
    extras,
  };
}

// ---------- Itinerario de cada uno ----------
// Parte del general sin mover nada. A cada uno le saca lo que cae cuando no está (llega después o se va antes)
// y mete en los huecos lo que votó y no tuvo quórum. Los planes de subgrupo se agendan una sola vez para todos
// los que lo votaron: van juntos, el mismo día y a la misma hora, o no va nadie.

const DAY_NAME: Record<Weekday, string> = { mon: "lunes", tue: "martes", wed: "miércoles", thu: "jueves", fri: "viernes", sat: "sábado", sun: "domingo" };
const dayName = (d: CityDay) => `${DAY_NAME[d.weekday]} ${Number(d.date.slice(8))}`;

function posOf(e: Entry, prev: [number, number]): [number, number] {
  return e.kind === "visita" ? [e.r.card.lat, e.r.card.lng] : prev;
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
  const lastLimit = late && canGoLate(it) ? Math.min(late, d.night ? d.night.start - 30 : late) : d.end;
  const parkLimit = it.r.card.category === "parque" ? Math.min(d.end, sunset + 30) : Infinity;
  // A la hora de inicio ya se está en la primera parada, salvo el día que llegan o si esa persona arranca más tarde.
  const fromLodging = d.day.kind !== "llegada" && d.start <= dayFrom;
  const raw = (a: [number, number], b: [number, number]) => rawTravel(distance(a, b)).minutes + (distance(a, b) / 1000) * 4;
  const out: Gap[] = [];
  let prevEnd = d.start;
  let prevPos = base;
  const blocks = [...d.entries, null];
  for (let i = 0; i < blocks.length; i++) {
    const next = blocks[i];
    const arrive = i === 0 && fromLodging ? prevEnd : prevEnd + travel(prevPos, it.pos).minutes;
    const lo = Math.max(arrive, open[0]);
    const nextPos = next ? posOf(next, it.pos) : null;
    const after = next?.kind === "visita" ? travel(it.pos, nextPos!).minutes : 0;
    const hi = Math.min(next ? next.start - after : lastLimit, open[1], parkLimit) - it.minutes;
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

export function personalizeAll(general: Itinerary, results: Results, city: City, decisions: Record<string, Decision>, members: string[]): Record<string, Itinerary> {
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
        Object.assign(copy, { entries: [], away: true, back: null, freeMinutes: 0 });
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

  // 2) Lo que no tuvo quórum: al menos dos ganas, o el imperdible de alguien.
  const candidates = results.cards
    .filter((r) => !inGeneral.has(r.card.id) && !groupLeft.has(r.card.id) && decisions[r.card.id]?.status !== "nofue")
    .filter((r) => r.likers.length >= 2 || r.musts.length > 0)
    // Primero lo de la noche (tiene hora), después lo de día en los huecos; dentro de cada uno, los imperdibles y lo más votado.
    .sort(
      (a, b) =>
        Number(b.card.time_pref === "noche") - Number(a.card.time_pref === "noche") ||
        b.musts.length - a.musts.length ||
        b.likes - a.likes ||
        b.score - a.score ||
        a.card.name.localeCompare(b.card.name),
    );

  for (const r of candidates) {
    const it = toItem(r, false, decisions[r.card.id]?.variant ?? r.topVariant);
    const fans = r.likers.filter((m) => plans.has(m));
    if (!fans.length) continue;
    const isFar = distance(base, it.pos) > FAR;
    // Va si pueden al menos dos juntos, o uno solo si para esa persona es imperdible.
    const enough = (who: string[]) => who.length >= 2 || (who.length === 1 && r.musts.includes(who[0]));
    const goesThere = (d: ItineraryDay) => d.entries.some((e) => e.kind === "visita" && e.r.card.zone === r.card.zone);
    const near = (d: ItineraryDay) =>
      Math.min(...d.entries.filter((e): e is Visit => e.kind === "visita").map((e) => distance([e.r.card.lat, e.r.card.lng], it.pos)), distance(base, it.pos));

    // Entre todos los días y huecos: donde pueden ir más de los que lo votaron y, a igualdad, donde menos desvío agrega.
    let best: { day: number; start: number; who: string[]; cost: number } | null = null;
    const consider = (day: number, start: number, who: string[], cost: number) => {
      if (!enough(who)) return;
      if (!best || who.length > best.who.length || (who.length === best.who.length && cost < best.cost)) best = { day, start, who, cost };
    };
    if (!it.fullDay)
      general.days.forEach((gd, di) => {
        if (!canDo(it, gd.day.weekday)) return;
        const mine = (m: string) => plans.get(m)!.days[di];
        if (it.night) {
          const lateBack = gd.entries.some((e) => e.kind === "visita" && e.fullDay && e.end > DAY_END + 30);
          if (lateBack || !nightFits(it, gd.day)) return;
          const ns = nightStart(it, gd.day);
          const fixed = slotFor(it, gd.day.weekday) != null;
          // Lo de la noche arranca después de lo último del día, con media hora para llegar.
          const ready = (m: string) => mine(m).entries.reduce((x, e) => Math.max(x, e.end), 0) + 30;
          const free = (m: string) =>
            !mine(m).night && (gd.day.people ? !!gd.day.people[m]?.night : true) && (!isFar || goesThere(mine(m))) && (!fixed || ready(m) <= ns);
          const who = fans.filter(free);
          const start = Math.max(ns, ...who.map(ready));
          if (gd.day.limit && start + it.minutes > toMin(gd.day.limit) + 30) return;
          consider(di, start, who, near(gd) / 1000);
        } else {
          const per = fans.map((m) => ({ m, gaps: !isFar || goesThere(mine(m)) ? gapsFor(mine(m), it, base, sunset) : [] }));
          const starts = [...new Set(per.flatMap((p) => p.gaps.map((g) => g.lo)))].sort((a, b) => a - b);
          for (const s of starts) {
            const going = per.map((p) => ({ m: p.m, g: p.gaps.find((g) => g.lo <= s && s <= g.hi) })).filter((x) => x.g);
            if (!going.length) continue;
            let cost = going.reduce((sum, x) => sum + x.g!.detour, 0) / going.length;
            // Lo de afuera, mejor con luz.
            if (it.outdoor) cost += Math.max(0, s + it.minutes - (sunset + 30)) * 0.1;
            consider(di, s, going.map((x) => x.m), cost);
          }
        }
      });

    const found = best as { day: number; start: number; who: string[] } | null;
    if (!found) {
      const reason = it.fullDay
        ? "Es de día entero y los días ya están armados con lo del grupo."
        : !general.days.some((d) => canDo(it, d.day.weekday))
          ? notOpen(it)
          : isFar
            ? "Queda lejos y el grupo no va para ese lado ningún día."
            : fans.length >= 2
              ? `No quedó un rato en que puedan ir juntos al menos dos de los que lo votaron (${joinEs(fans)}).`
              : noRoom(it);
      for (const m of fans) plans.get(m)!.left.push({ r, reason });
      continue;
    }
    for (const m of found.who) {
      const p = plans.get(m)!;
      const d = p.days[found.day];
      let v: Visit;
      if (it.night) {
        v = { kind: "visita", r, variant: it.variant, variantLabel: it.variantLabel, start: found.start, end: found.start + it.minutes, travel: null };
        d.night = v;
      } else {
        const g = gapsFor(d, it, base, sunset).find((x) => x.lo <= found.start && found.start <= x.hi)!;
        v = insertAt(d, it, g.index, found.start, base);
      }
      v.personal = found.who.filter((x) => x !== m);
      p.added++;
    }
    const when = `el ${dayName(general.days[found.day].day)} a las ${fmt(found.start)}`;
    for (const m of fans.filter((x) => !found.who.includes(x))) {
      const d = plans.get(m)!.days[found.day];
      plans.get(m)!.left.push({ r, reason: `${joinEs(found.who)} ${found.who.length > 1 ? "van" : "va"} ${when}; ${d.away ? "a esa hora no estás" : "a esa hora tenés otra cosa del plan"}.` });
    }
  }

  // 3) Cierre: tiempo libre y costo de cada uno.
  return Object.fromEntries(
    members.map((m) => {
      const p = plans.get(m)!;
      let cost = 0;
      for (const d of p.days) {
        // Lo de la noche arranca después de lo último del día (con media hora para llegar).
        const lastEnd = d.entries.reduce((x, e) => Math.max(x, e.end), 0);
        if (d.night && d.night.start < lastEnd + 30 && !d.night.r.card.slots.length) {
          const len = d.night.end - d.night.start;
          d.night = { ...d.night, start: lastEnd + 30, end: lastEnd + 30 + len };
        }
        const busy = busyMinutes(d.entries, d.start, d.end);
        const whole = d.entries.find((e): e is Visit => e.kind === "visita" && !!e.fullDay);
        d.freeMinutes = d.away ? 0 : whole ? Math.max(0, d.end - whole.end) : Math.max(0, d.end - d.start - busy);
        for (const e of [...d.entries, ...(d.night ? [d.night] : [])]) if (e.kind === "visita") cost += toItem(e.r, false, e.variant).cost;
      }
      return [m, { ...general, person: m, days: p.days, mineLeftovers: p.left, cost, extras: p.added }];
    }),
  );
}

// El de una sola persona (se arma igual junto con el de los demás, para que los planes de subgrupo coincidan).
export function personalize(general: Itinerary, results: Results, city: City, decisions: Record<string, Decision>, person: string): Itinerary {
  const members = city.voters ?? [...new Set([person, ...results.cards.flatMap((r) => r.likers)])];
  return personalizeAll(general, results, city, decisions, members.includes(person) ? members : [...members, person])[person];
}

// ---------- Itinerario guardado ----------

export type SavedItinerary = {
  generatedAt: string;
  by: string | null;
  editedAt?: string; // última edición a mano
  editedBy?: string | null;
  inputs: string; // con qué votos y mesa se generó, para avisar si cambiaron
  general: Itinerary;
  people: Record<string, Itinerary>;
};

// Resumen de lo que usa el itinerario (votos, mesa y los días del viaje): si cambia, el guardado quedó viejo.
export function inputsKey(results: Results, decisions: Record<string, Decision>, city?: City) {
  const cards = results.cards.map((r) => `${r.card.id}:${r.score}:${r.likers.join(",")}:${r.topVariant ?? ""}`).sort();
  const dec = Object.entries(decisions)
    .map(([id, d]) => `${id}:${d.status}:${d.variant ?? ""}`)
    .sort();
  const days = city?.days.map((d) => [d.date, d.from, d.to, d.limit, !!d.no_night, d.present, d.people]);
  return JSON.stringify(days ? [cards, dec, days] : [cards, dec]);
}

// ---------- Edición a mano ----------
// El itinerario generado es una base: se puede reordenar, mover de día, cambiar duraciones, sacar y agregar.
// Al cambiar algo, el día se recalcula en el orden que quedó (no se reordena solo) y se avisa lo que no cierra.

export function retimeDay(d: ItineraryDay, city: City): ItineraryDay {
  const base: [number, number] = [city.base.lat, city.base.lng];
  const wd = d.day.weekday;
  const [from, to] = window(d.day);
  const late = lateEnd(d.day);
  const visits = d.entries.filter((e): e is Visit => e.kind === "visita");
  if (visits.length === 1 && visits[0].fullDay) return d;
  let now = from;
  let pos = base;
  let first = true;
  let lunchDone = !(from <= LUNCH_FROM && to >= LUNCH_LATEST + LUNCH_MIN);
  let lastName: string | null = null;
  const entries: Entry[] = [];
  const lunchNow = () => {
    const s = Math.max(now, LUNCH_FROM - 30);
    entries.push({ kind: "almuerzo", start: s, end: s + LUNCH_MIN, near: lastName });
    now = s + LUNCH_MIN;
    lunchDone = true;
  };
  for (const v of visits) {
    if (!lunchDone && now >= LUNCH_FROM) lunchNow();
    const it = toItem(v.r, true, v.variant);
    const minutes = v.custom ?? it.minutes;
    const t = travel(pos, it.pos);
    let arrive = first ? now : now + t.minutes;
    const open = opening(it, wd);
    const slot = slotFor(it, wd);
    let start = open ? (slot ?? Math.max(arrive, open[0])) : arrive;
    let end = start + minutes;
    // Si cruzaría el almuerzo y ya es hora, se come antes (un mercado o algo muy largo cuentan como almuerzo).
    const asLunch = !lunchDone && start < LUNCH_LATEST && end > LUNCH_FROM && (it.r.card.category === "mercado" || (minutes >= 240 && start <= LUNCH_FROM));
    if (!lunchDone && !asLunch && end > LUNCH_LATEST + 30 && start < LUNCH_LATEST && now >= LUNCH_FROM - 75 && !slot) {
      lunchNow();
      arrive = first ? now : now + t.minutes;
      start = open ? Math.max(arrive, open[0]) : arrive;
      end = start + minutes;
    }
    if (asLunch) lunchDone = true;
    let warn: string | undefined;
    if (!open) warn = "Ese día está cerrado.";
    else if (slot != null && arrive > slot) warn = `Llegás tarde: empieza a las ${fmt(slot)}.`;
    else if (end > open[1]) warn = `Cierra a las ${fmt(open[1])}.`;
    else if (end > (late && canGoLate(it) ? late : to)) warn = `Termina a las ${fmt(end)}, después del horario de paseo.`;
    else if (it.r.card.category === "parque" && end > toMin(city.sunset) + 30) warn = "Es un parque y para esa hora ya es de noche.";
    entries.push({ ...v, start, end, travel: t.minutes ? t : null, lunch: asLunch || undefined, warn });
    now = end;
    pos = it.pos;
    first = false;
    lastName = it.r.card.name;
  }
  if (!lunchDone && now <= LUNCH_LATEST + 30 && Math.max(now, LUNCH_FROM - 30) + LUNCH_MIN <= to) lunchNow();
  let night = d.night;
  if (night) {
    const len = night.end - night.start;
    const last = entries.reduce((m, e) => Math.max(m, e.end), 0);
    const ni = toItem(night.r, true, night.variant);
    const start = ni.r.card.slots.length ? nightStart(ni, d.day) : Math.max(nightStart(ni, d.day), last + 30);
    night = { ...night, start, end: start + len };
  }
  const lastVisit = [...entries].reverse().find((e): e is Visit => e.kind === "visita");
  const back = lastVisit && !night ? travel([lastVisit.r.card.lat, lastVisit.r.card.lng], base) : null;
  return { ...d, entries, night, freeMinutes: Math.max(0, to - from - busyMinutes(entries, from, to)), back: back && back.meters > FAR ? back : null };
}

function recost(plan: Itinerary): Itinerary {
  const visits = plan.days.flatMap((d) => [...d.entries, ...(d.night ? [d.night] : [])]).filter((e): e is Visit => e.kind === "visita");
  const cost = visits.reduce((s, v) => s + (toItem(v.r, true, v.variant).cost ?? 0), 0);
  const ids = new Set(visits.map((v) => v.r.card.id));
  const leftovers = plan.leftovers.filter((l) => !ids.has(l.r.card.id));
  const coreScheduled = plan.person ? plan.coreScheduled : Math.max(0, plan.core - leftovers.length);
  return { ...plan, cost, edited: true, coreScheduled, leftovers, mineLeftovers: plan.mineLeftovers.filter((l) => !ids.has(l.r.card.id)) };
}

function withDays(plan: Itinerary, city: City, change: (days: ItineraryDay[]) => number[]): Itinerary {
  const days = plan.days.map((d) => ({ ...d, entries: [...d.entries] }));
  const touched = change(days);
  for (const i of new Set(touched)) days[i] = retimeDay(days[i], city);
  return recost({ ...plan, days });
}

const visitsOf = (d: ItineraryDay) => d.entries.filter((e): e is Visit => e.kind === "visita");
const findVisit = (plan: Itinerary, id: string) => {
  for (let di = 0; di < plan.days.length; di++) {
    const d = plan.days[di];
    const i = d.entries.findIndex((e) => e.kind === "visita" && e.r.card.id === id);
    if (i >= 0) return { di, i };
    if (d.night?.r.card.id === id) return { di, i: -1 };
  }
  return null;
};

// Sube o baja una parada dentro del día (saltando el almuerzo, que se vuelve a ubicar solo).
export function moveWithinDay(plan: Itinerary, city: City, id: string, dir: -1 | 1): Itinerary {
  return withDays(plan, city, (days) => {
    const at = findVisit(plan, id);
    if (!at || at.i < 0) return [];
    const d = days[at.di];
    const list = visitsOf(d);
    const k = list.findIndex((v) => v.r.card.id === id);
    const j = k + dir;
    if (j < 0 || j >= list.length) return [];
    [list[k], list[j]] = [list[j], list[k]];
    d.entries = list;
    return [at.di];
  });
}

// Pasa una parada (o lo de la noche) a otro día; va al final de ese día.
export function moveToDay(plan: Itinerary, city: City, id: string, target: number): Itinerary {
  return withDays(plan, city, (days) => {
    const at = findVisit(plan, id);
    if (!at || at.di === target) return [];
    const from = days[at.di];
    if (at.i < 0) {
      if (days[target].night) return [];
      days[target] = { ...days[target], night: from.night };
      days[at.di] = { ...from, night: null };
      return [at.di, target];
    }
    const v = from.entries[at.i] as Visit;
    from.entries = from.entries.filter((_, i) => i !== at.i);
    days[target].entries = [...visitsOf(days[target]), { ...v, fullDay: undefined }];
    return [at.di, target];
  });
}

export function setDuration(plan: Itinerary, city: City, id: string, minutes: number): Itinerary {
  return withDays(plan, city, (days) => {
    const at = findVisit(plan, id);
    if (!at) return [];
    const d = days[at.di];
    if (at.i < 0) {
      if (d.night) d.night = { ...d.night, custom: minutes, end: d.night.start + minutes };
    } else d.entries[at.i] = { ...(d.entries[at.i] as Visit), custom: Math.max(5, minutes) };
    return [at.di];
  });
}

// Saca una parada: queda en la lista de lo que no entró.
export function removeVisit(plan: Itinerary, city: City, id: string): Itinerary {
  const at = findVisit(plan, id);
  if (!at) return plan;
  const d = plan.days[at.di];
  const v = at.i < 0 ? d.night! : (d.entries[at.i] as Visit);
  const next = withDays(plan, city, (days) => {
    if (at.i < 0) days[at.di] = { ...days[at.di], night: null };
    else days[at.di].entries = days[at.di].entries.filter((_, i) => i !== at.i);
    return [at.di];
  });
  const left = { r: v.r, reason: "Lo sacaron del itinerario a mano." };
  return v.personal ? { ...next, mineLeftovers: [...next.mineLeftovers, left] } : { ...next, leftovers: [...next.leftovers, left] };
}

// Agrega algo que había quedado afuera, al final del día elegido (o a la noche, si es de noche).
export function addVisit(plan: Itinerary, city: City, r: CardResult, variant: string | null, target: number, personal?: string[]): Itinerary {
  const it = toItem(r, true, variant);
  const v: Visit = { kind: "visita", r, variant, variantLabel: it.variantLabel, start: 0, end: it.minutes, travel: null, personal };
  return withDays(plan, city, (days) => {
    const d = days[target];
    if (it.night && !d.night) days[target] = { ...d, night: v };
    else d.entries = [...visitsOf(d), v];
    return [target];
  });
}

// Arrastrar y soltar: pone la parada antes de otra (beforeId) o al final del día elegido (beforeId = null).
export function moveVisit(plan: Itinerary, city: City, id: string, target: number, beforeId: string | null): Itinerary {
  if (id === beforeId) return plan;
  return withDays(plan, city, (days) => {
    const at = findVisit(plan, id);
    if (!at || at.i < 0) return [];
    const v = days[at.di].entries[at.i] as Visit;
    days[at.di].entries = days[at.di].entries.filter((_, i) => i !== at.i);
    const list = visitsOf(days[target]);
    const k = beforeId ? list.findIndex((x) => x.r.card.id === beforeId) : -1;
    list.splice(k < 0 ? list.length : k, 0, { ...v, fullDay: undefined });
    days[target].entries = list;
    return [at.di, target];
  });
}

// ---------- Pasar por el alojamiento antes de la noche ----------
// Si entre lo último del día y el plan de la noche hay más de 2 horas, se vuelve al alojamiento y se sale de nuevo.
export const NIGHT_BREAK = 120;

export type NightBreak = { backAt: number; back: Travel; leaveAt: number; go: Travel };

export function nightBreak(d: ItineraryDay, base: [number, number]): NightBreak | null {
  if (!d.night) return null;
  const last = [...d.entries].reverse().find((e): e is Visit => e.kind === "visita");
  const lastEnd = d.entries.reduce((m, e) => Math.max(m, e.end), d.start);
  if (d.night.start - lastEnd <= NIGHT_BREAK) return null;
  const from: [number, number] = last ? [last.r.card.lat, last.r.card.lng] : base;
  const nightPos: [number, number] = [d.night.r.card.lat, d.night.r.card.lng];
  // Para mostrar se usa el tiempo real aunque sea corto (acá sí importa a qué hora salir).
  const back = rawTravel(distance(from, base));
  const go = rawTravel(distance(base, nightPos));
  return { backAt: lastEnd, back, leaveAt: d.night.start - Math.max(go.minutes, 5), go };
}

// Al final del día siempre se vuelve al alojamiento: desde lo de la noche, o desde la última parada.
export function dayEnd(d: ItineraryDay, base: [number, number]): { at: number; back: Travel } | null {
  const last = d.night ?? [...d.entries].reverse().find((e): e is Visit => e.kind === "visita");
  if (!last) return null;
  const at = d.night ? d.night.end : d.entries.reduce((m, e) => Math.max(m, e.end), d.start);
  return { at, back: rawTravel(distance([last.r.card.lat, last.r.card.lng], base)) };
}
