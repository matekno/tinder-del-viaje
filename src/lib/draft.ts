// Los borradores del itinerario. La recomendación la arma el algoritmo (itinerary.ts) y nunca se edita: un borrador es una
// copia con nombre y autor que se toca a mano. Guarda bloques con su hora: nada se recalcula ni se reordena solo.
// Los traslados entre bloques, el tiempo libre y los avisos se deducen al mostrarlo.
// Un borrador es el plan de todos: el del grupo y el de cada persona son vistas del mismo documento.
import { SLACK, eatsLunch, fmt, grid, opening, slotFor, toItem, toMin, type Entry, type Itinerary, type ItineraryDay, type SavedItinerary, type Split, type Visit } from "./itinerary";
import { effective } from "./results";
import type { Agenda, Avail } from "./schedule";
import { BLOCK_NOTE_MAX, cleanNote, type CardNotes, type PlanNote } from "./notes";
import { MIN_TRAVEL, rawTravel, type Travel } from "./travel";
import type { Card, CardResult, City, CityId, Results, Weekday } from "./types";
import { daysEs, joinEs, minutesLabel } from "./ui";

export const SNAP = 15;
export const LUNCH = {
  rapido: { label: "Rápido", minutes: 30, hint: "algo al paso" },
  normal: { label: "Normal", minutes: 60, hint: "sentarse a comer" },
  largo: { label: "Largo", minutes: 90, hint: "sin apuro" },
} as const;
export type LunchSize = keyof typeof LUNCH;

export type Block = {
  id: string;
  kind: "visita" | "almuerzo" | "propio";
  date: string;
  start: number; // minutos desde las 00:00, de a 15
  minutes: number;
  manual?: boolean; // la duración se puso a mano (no es la de una opción de la carta)
  card?: string; // visita: la carta
  variant?: string | null; // visita: la opción con la que va el grupo
  options?: Record<string, { variant?: string | null; minutes?: number }>; // la opción o la duración de cada uno, si es otra
  who?: string[] | null; // null = todo el grupo; una lista = plan de subgrupo
  out?: string[]; // de los que irían, los que no van a esto
  lunch?: boolean; // visita donde además se almuerza (un mercado)
  size?: LunchSize; // almuerzo
  title?: string; // bloque propio
  note?: string; // la nota de este bloque, solo en este borrador (la de la carta, para todos los planes, va en Ctx.notes)
};

export type LogEntry = { by: string | null; at: string; text: string };
export type DraftMeta = {
  id: string;
  city: CityId;
  name: string;
  author: string | null;
  rev: number; // sube con cada guardado: si dos editan a la vez, el segundo se entera
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  count: number;
};
export type Draft = DraftMeta & { blocks: Block[]; log: LogEntry[] };

// Todo lo que hace falta para mostrar y validar un borrador.
export type Ctx = {
  city: City;
  members: string[]; // los que votan en la ciudad
  cards: Record<string, CardResult>;
  agenda: Agenda;
  sunset: number;
  weekday: Record<string, Weekday>;
  axis: [number, number]; // de qué hora a qué hora va la agenda
  notes: CardNotes; // las notas de cada carta, que valen para todos los planes
};

export const snap = (m: number) => Math.round(m / SNAP) * SNAP;
export const newId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");

// En el itinerario, todo lugar que se visita por dentro se puede también ver de afuera: gratis, un rato y a cualquier hora
// (como las opciones "verlo de afuera" que ya traen algunas cartas). No se suma a lo que ya es de afuera y gratis (un
// parque, una calle), a las excursiones ni a lo de la noche, ni a las cartas que ya tienen una opción así.
// Si la carta no tenía opciones, también aparece "Entrar", que es la carta tal cual.
export const OUTSIDE = "de-afuera";
export const INSIDE = "entrar";
const NO_OUTSIDE = ["excursion", "noche"];
export function withOutside(card: Card): Card {
  const variants = card.variants ?? [];
  const freeOutside = (o: boolean | undefined, amount: number | null) => !!o && !amount;
  if (NO_OUTSIDE.includes(card.category) || freeOutside(card.outdoor, card.price.amount) || variants.some((v) => freeOutside(v.outdoor, v.price.amount))) return card;
  const outside = {
    id: OUTSIDE,
    label: "Verlo de afuera",
    price: { amount: 0, currency: card.price.currency, label: "Gratis" },
    duration: { minutes: 20, class: "rapida" as const },
    outdoor: true,
  };
  const inside = { id: INSIDE, label: "Entrar", price: card.price, duration: card.duration };
  return { ...card, variants: variants.length ? [...variants, outside] : [inside, outside] };
}

export function makeCtx(city: City, members: string[], results: Results, agenda: Agenda, notes: CardNotes = {}): Ctx {
  // La agenda arranca a las 8, o antes si un traslado empieza más temprano.
  const first = Math.min(8 * 60, ...agenda.fixed.flatMap((f) => f.items.map((i) => i.start)).filter((s) => s >= 5 * 60));
  return {
    city,
    members,
    cards: Object.fromEntries(results.cards.map((r) => [r.card.id, { ...r, card: withOutside(r.card) }])),
    agenda,
    sunset: toMin(city.sunset),
    weekday: Object.fromEntries(city.days.map((d) => [d.date, d.weekday])),
    axis: [Math.floor(first / 60) * 60, 24 * 60],
    notes,
  };
}

// ---------- quién está a cada hora ----------

// La disponibilidad de una persona ese día; sin persona, la de la mayoría del grupo.
export function availOf(ctx: Ctx, date: string, m: string | null): Avail {
  const d = ctx.agenda.days[date];
  if (!d) return {};
  return m ? (d.avail[m] ?? {}) : d.group;
}

// Por qué no puede estar de s a e (null si puede).
export function absence(a: Avail, s: number, e: number): string | null {
  if (a.away) return a.why ?? "ese día no está";
  if (a.from != null && s < a.from) return a.early ?? "a esa hora todavía no llegó";
  if (a.until != null && e > a.until) return a.late ?? "a esa hora ya se fue";
  return null;
}

// Los traslados del viaje que le tocan a quien mira: los suyos, o los de la mayoría si mira el plan del grupo.
export const fixedFor = (ctx: Ctx, date: string, viewer: string | null) => ctx.agenda.fixed.filter((f) => f.date === date && (viewer ? f.who.includes(viewer) : f.main));

// ---------- los bloques ----------

export const cardOf = (ctx: Ctx, b: Block): CardResult | null => (b.kind === "visita" && b.card ? (ctx.cards[b.card] ?? null) : null);

export function posOf(ctx: Ctx, b: Block): [number, number] | null {
  const r = cardOf(ctx, b);
  return r ? [r.card.lat, r.card.lng] : null;
}

// Los que irían: todo el grupo o el subgrupo, menos los que dijeron que no van.
export const invited = (ctx: Ctx, b: Block) => (b.who ?? ctx.members).filter((m) => !b.out?.includes(m));

export function variantFor(b: Block, m: string | null): string | null {
  const own = m ? b.options?.[m] : undefined;
  return own && own.variant !== undefined ? own.variant : (b.variant ?? null);
}

export const variantMinutes = (r: CardResult, variant: string | null) => Math.max(SNAP, snap(effective(r.card, variant).duration.minutes));

// Cuánto dura el bloque para esa persona (su opción o su duración, si puso otra).
export function minutesFor(ctx: Ctx, b: Block, m: string | null): number {
  const own = m ? b.options?.[m] : undefined;
  if (own?.minutes != null) return own.minutes;
  if (own && own.variant !== undefined) {
    const r = cardOf(ctx, b);
    if (r) return variantMinutes(r, own.variant);
  }
  return b.minutes;
}

export const endFor = (ctx: Ctx, b: Block, m: string | null) => b.start + minutesFor(ctx, b, m);

export const attends = (ctx: Ctx, b: Block, m: string) => invited(ctx, b).includes(m) && absence(availOf(ctx, b.date, m), b.start, endFor(ctx, b, m)) === null;

// De los que irían, los que a esa hora están.
export const goers = (ctx: Ctx, b: Block) => invited(ctx, b).filter((m) => absence(availOf(ctx, b.date, m), b.start, endFor(ctx, b, m)) === null);

// Quiénes van a los dos bloques. Mirando el plan de una persona, solo cuenta ella.
export function shared(ctx: Ctx, a: Block, b: Block, viewer: string | null): string[] {
  if (viewer) return attends(ctx, a, viewer) && attends(ctx, b, viewer) ? [viewer] : [];
  const ga = goers(ctx, a);
  return goers(ctx, b).filter((m) => ga.includes(m));
}

// Lo anotado para este bloque: primero lo de este borrador, después lo de la carta (que va en todos los planes).
export function notesOf(ctx: Ctx, b: Block): PlanNote[] {
  const out: PlanNote[] = [];
  if (b.note) out.push({ text: b.note, scope: "plan" });
  const card = b.kind === "visita" && b.card ? ctx.notes[b.card] : undefined;
  if (card) out.push({ text: card.text, scope: "lugar" });
  return out;
}

export function nameOf(ctx: Ctx, b: Block) {
  if (b.kind === "almuerzo") return "el almuerzo";
  if (b.kind === "propio") return b.title || "el bloque propio";
  return cardOf(ctx, b)?.card.name ?? "una carta que ya no está";
}

export type Previous = { block: Block; end: number; travel: Travel; free: number };

// Lo último con lugar antes de este bloque, para la misma gente: de ahí sale el traslado.
// free es el tiempo que queda para viajar (descontando el almuerzo u otro bloque que haya en el medio).
export function previous(ctx: Ctx, blocks: Block[], b: Block, viewer: string | null): Previous | null {
  const pos = posOf(ctx, b);
  if (!pos) return null;
  const mine = blocks.filter((o) => o.date === b.date && o.id !== b.id && shared(ctx, b, o, viewer).length > 0);
  let best: { block: Block; end: number; pos: [number, number] } | null = null;
  for (const o of mine) {
    const p = posOf(ctx, o);
    if (!p) continue;
    const end = endFor(ctx, o, viewer);
    if (end <= b.start && (!best || end > best.end)) best = { block: o, end, pos: p };
  }
  if (!best) return null;
  const from = best.end;
  const between = mine.filter((o) => !posOf(ctx, o) && o.start >= from && endFor(ctx, o, viewer) <= b.start).reduce((sum, o) => sum + minutesFor(ctx, o, viewer), 0);
  return { block: best.block, end: best.end, travel: rawTravel(best.pos, pos), free: b.start - best.end - between };
}

// ---------- avisos: nunca mueve nada, solo dice qué no cierra ----------

export type Warning = { level: "no" | "ojo"; text: string };
// ¿Le falta tiempo de viaje para llegar desde lo anterior?
export const short = (pr: Previous) => pr.travel.minutes > MIN_TRAVEL && pr.free < pr.travel.minutes - SLACK;

export const TIGHT = 10;
export const SHORT_HOP = 20; // un traslado de hasta 20 minutos sin margen es un "justo": son estimados

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function check(ctx: Ctx, blocks: Block[], b: Block, viewer: string | null): Warning[] {
  const out: Warning[] = [];
  if (viewer && !attends(ctx, b, viewer)) return out;
  const s = b.start;
  const e = endFor(ctx, b, viewer);
  const wd = ctx.weekday[b.date];

  if (b.kind === "visita") {
    const r = cardOf(ctx, b);
    if (!r) out.push({ level: "no", text: "Esta carta ya no está en el mazo" });
    else {
      const it = toItem(r, false, variantFor(b, viewer));
      const open = opening(it, wd);
      const slot = slotFor(it, wd);
      if (slot === null) out.push({ level: "no", text: `Ese día no hay: es los ${daysEs([...new Set(r.card.slots.flatMap((x) => x.days))])}` });
      else if (!open) out.push({ level: "no", text: it.only.length && !it.only.includes(wd) ? `Solo abre los ${daysEs(it.only)}` : `Los ${daysEs([wd])} está cerrado` });
      else {
        if (slot !== undefined && s !== slot) out.push({ level: "no", text: `Tiene hora fija: empieza a las ${fmt(slot)}` });
        if (s < open[0]) out.push({ level: "no", text: `Abre a las ${fmt(open[0])}` });
        // Un bar que cierra a las 2 de la mañana cierra al otro día, y lo que no tiene horario no cierra a medianoche.
        else if (it.hours && e > (open[1] <= open[0] ? open[1] + 24 * 60 : open[1])) out.push({ level: "no", text: `Cierra a las ${fmt(open[1])}` });
      }
      if (r.card.category === "parque" && e > ctx.sunset + 30) out.push({ level: "ojo", text: `Es un parque: a las ${fmt(ctx.sunset + 30)} ya es de noche` });
      // Se puede achicar todo lo que se quiera: solo se avisa que la visita lleva más.
      const needs = effective(r.card, variantFor(b, viewer)).duration.minutes;
      if (e - s <= needs - SNAP) out.push({ level: "ojo", text: `Queda corto: le diste ${minutesLabel(e - s)} y lleva ${minutesLabel(needs)}` });
    }
  }

  if (!viewer) {
    const inv = invited(ctx, b);
    const can = goers(ctx, b);
    if (!inv.length) out.push({ level: "no", text: "No va nadie" });
    else if (!can.length) out.push({ level: "no", text: capital(absence(availOf(ctx, b.date, inv[0]), s, e) ?? "a esa hora no hay nadie") });
    else {
      const miss = inv.filter((m) => !can.includes(m));
      const r = cardOf(ctx, b);
      // En un plan de subgrupo falta cualquiera de los que van; en lo del grupo, solo se avisa por los que lo votaron.
      const care = b.who ? miss : miss.filter((m) => r?.likers.includes(m));
      if (care.length)
        out.push(
          b.who
            ? { level: "no", text: `${joinEs(care)} no ${care.length > 1 ? "están" : "está"} a esa hora` }
            : { level: "ojo", text: `${joinEs(care)} ${care.length > 1 ? "lo votaron y no están" : "lo votó y no está"} a esa hora` },
        );
    }
  }

  for (const o of blocks) {
    if (o.id === b.id || o.date !== b.date) continue;
    const os = o.start;
    const oe = endFor(ctx, o, viewer);
    if (!(s < oe && os < e)) continue;
    const both = shared(ctx, b, o, viewer);
    if (!both.length) continue;
    const whole = viewer || both.length === goers(ctx, b).length || (both.length === goers(ctx, o).length && !b.who);
    out.push({
      level: "no",
      text: whole ? `Se pisa con ${nameOf(ctx, o)}` : `${joinEs(both)} ${both.length > 1 ? "están" : "está"} en dos cosas a la vez (${nameOf(ctx, o)})`,
    });
  }

  // Los traslados son estimados: si faltan menos de 5 minutos no se dice nada (la recomendación redondea igual),
  // y si faltan menos de 10, o el traslado es corto, es un "justo", no un "no llegás".
  const pr = previous(ctx, blocks, b, viewer);
  if (pr && short(pr)) {
    const tight = pr.travel.minutes - pr.free <= TIGHT || pr.travel.minutes <= SHORT_HOP;
    out.push({ level: tight ? "ojo" : "no", text: `${tight ? "Justo" : "No llegás"}: son ${pr.travel.minutes} min desde ${nameOf(ctx, pr.block)} y hay ${Math.max(0, pr.free)}` });
  }
  return out;
}

// ---------- hacer lugar: lo único que mueve otros bloques, y solo cuando lo piden ----------

// Lo que tiene hora fija ese día (un tour, un partido) no se corre.
export function pinned(ctx: Ctx, b: Block): boolean {
  const r = cardOf(ctx, b);
  return !!r && typeof slotFor(toItem(r, false, b.variant ?? null), ctx.weekday[b.date]) === "number";
}

const overlap = (ctx: Ctx, a: Block, b: Block, viewer: string | null) => a.start < endFor(ctx, b, viewer) && b.start < endFor(ctx, a, viewer);

// ¿Entra o donde está, mirando solo lo que no se mueve (anchors)? Ni se pisa ni le falta viaje.
function fits(ctx: Ctx, all: Block[], o: Block, anchors: Set<string>, viewer: string | null) {
  for (const x of all) if (anchors.has(x.id) && x.date === o.date && overlap(ctx, o, x, viewer) && shared(ctx, o, x, viewer).length > 0) return false;
  const pr = previous(ctx, all, o, viewer);
  return !(pr && anchors.has(pr.block.id) && short(pr));
}

export type Room = {
  blocks: Block[]; // cómo queda el plan
  start: number | null; // si el bloque mismo se corre (cayó en medio de otra cosa), a qué hora queda
  delta: number; // cuánto se corre lo que sigue: positivo más tarde, negativo más temprano
  count: number; // cuántos bloques se corren
};

// Qué habría que mover para que b entre donde está: si cayó en medio de otra cosa, empieza cuando esa termina;
// y lo que viene después ese día se corre todo junto lo justo (o se adelanta, si quedó un hueco y pull es true).
export function room(ctx: Ctx, blocks: Block[], id: string, viewer: string | null, pull = false): Room | null {
  const src = blocks.find((x) => x.id === id);
  if (!src) return null;
  const [, to] = ctx.axis;
  const day = blocks.filter((x) => x.date === src.date && x.id !== id);
  let b = src;

  // 1. Si empieza en medio de algo que ya venía, va después (con el viaje, si hace falta).
  const before = day.filter((x) => x.start < b.start && shared(ctx, b, x, viewer).length > 0);
  const busy = before.filter((x) => endFor(ctx, x, viewer) > b.start);
  if (busy.length && !pinned(ctx, b)) {
    const ids = new Set(before.map((x) => x.id));
    let s = Math.ceil(Math.max(...busy.map((x) => endFor(ctx, x, viewer))) / SNAP) * SNAP;
    while (s < to - SNAP && !fits(ctx, [...day, { ...b, start: s }], { ...b, start: s }, ids, viewer)) s += SNAP;
    b = { ...b, start: s };
  }

  // 2. Lo que sigue (menos lo que tiene hora fija) se corre todo junto.
  const follow = day.filter((x) => x.start >= src.start && !pinned(ctx, x) && shared(ctx, b, x, viewer).length > 0).sort((p, q) => p.start - q.start);
  const next = follow[0];
  const moving = next ? day.filter((x) => x.start >= next.start && !pinned(ctx, x)) : [];
  const anchors = new Set([b.id, ...day.filter((x) => x.start < src.start).map((x) => x.id)]);
  const shifted = (d: number) => [...day.map((x) => (moving.includes(x) ? { ...x, start: x.start + d } : x)), b];
  const ok = (d: number) => {
    const all = shifted(d);
    return moving.every((x) => fits(ctx, all, all.find((o) => o.id === x.id)!, anchors, viewer));
  };
  let delta = 0;
  if (next) {
    const last = Math.max(...moving.map((x) => x.start));
    while (!ok(delta) && last + delta < to - SNAP) delta += SNAP;
    if (!ok(delta)) delta = 0;
    else if (delta === 0 && pull) while (next.start + delta - SNAP >= endFor(ctx, b, viewer) && ok(delta - SNAP)) delta -= SNAP;
  }
  if (b === src && delta === 0) return null;
  return { blocks: blocks.map((x) => (x.id === id ? b : moving.includes(x) ? { ...x, start: x.start + delta } : x)), start: b === src ? null : b.start, delta, count: delta ? moving.length : 0 };
}

// Cómo contarlo, en un botón o en el registro.
export function roomLabel(r: Room) {
  const parts: string[] = [];
  if (r.start != null) parts.push(`empieza a las ${fmt(r.start)}`);
  if (r.delta) parts.push(`lo que sigue se ${r.delta > 0 ? "corre" : "adelanta"} ${minutesLabel(Math.abs(r.delta))}`);
  return parts.join(" y ");
}

// ---------- intercambiar dos días ----------

// ¿Puede pasar este bloque a ese otro día, a la misma hora? Si no, por qué se queda.
// Lo que tiene hora fija y también se hace ese otro día va, pero a la hora de ese día.
function moveTo(ctx: Ctx, b: Block, date: string): { why: string | null; start: number } {
  let start = b.start;
  const r = cardOf(ctx, b);
  if (r) {
    const wd = ctx.weekday[date];
    const it = toItem(r, false, b.variant ?? null);
    const slot = slotFor(it, wd);
    if (slot === null) return { why: `solo hay los ${daysEs([...new Set(r.card.slots.flatMap((x) => x.days))])}`, start };
    if (!opening(it, wd)) return { why: it.only.length && !it.only.includes(wd) ? `solo abre los ${daysEs(it.only)}` : `los ${daysEs([wd])} está cerrado`, start };
    if (typeof slot === "number") start = slot;
  }
  // El horario de ese otro día: lo que cae antes de llegar o después de salir para un traslado no entra.
  if (!b.who) return { why: absence(availOf(ctx, date, null), start, start + b.minutes), start };
  // Un plan de subgrupo se queda si alguno de los que hoy van no puede ese otro día.
  const can = goers(ctx, { ...b, date, start });
  const lost = goers(ctx, b).filter((m) => !can.includes(m));
  return { why: lost.length ? `${joinEs(lost)} no ${lost.length > 1 ? "están" : "está"} ese día a esa hora` : null, start };
}

export type Swap = {
  blocks: Block[]; // cómo queda el plan
  moved: number; // cuántos bloques cambian de día
  stay: { name: string; date: string; why: string }[]; // los que se quedan donde están, y por qué
  bad: string[]; // los que quedarían con algo que no cierra (en rojo) y antes estaban bien
};

// Intercambia lo de dos días, todo lo que se pueda: cada bloque pasa al otro día a la misma hora.
// Se queda donde está lo que tiene día fijo, lo que ese otro día no abre y lo que cae fuera del horario del grupo.
export function swapDays(ctx: Ctx, blocks: Block[], a: string, b: string): Swap {
  const stay: Swap["stay"] = [];
  let moved = 0;
  const out = blocks.map((x) => {
    if (x.date !== a && x.date !== b) return x;
    const { why, start } = moveTo(ctx, x, x.date === a ? b : a);
    if (why) {
      stay.push({ name: nameOf(ctx, x), date: x.date, why });
      return x;
    }
    moved++;
    return { ...x, date: x.date === a ? b : a, start };
  });
  const red = (all: Block[], x: Block) => check(ctx, all, x, null).some((w) => w.level === "no");
  const before = new Set(blocks.filter((x) => red(blocks, x)).map((x) => x.id));
  const bad = out.filter((x) => (x.date === a || x.date === b) && !before.has(x.id) && red(out, x)).map((x) => nameOf(ctx, x));
  return { blocks: out, moved, stay, bad };
}

// ¿Le falta el almuerzo a ese día? Solo si a la hora de comer se está libre (aunque recién se llegue).
export function needsLunch(ctx: Ctx, blocks: Block[], date: string, viewer: string | null) {
  const a = availOf(ctx, date, viewer);
  if (a.away || !eatsLunch(a.from ?? 0, a.until ?? 24 * 60)) return false;
  return !blocks.some(
    (b) => b.date === date && (b.kind === "almuerzo" || b.lunch) && (viewer ? attends(ctx, b, viewer) : !b.who) && b.start < 16 * 60 && b.start + b.minutes > 11 * 60 + 30,
  );
}

// ---------- de la recomendación a un borrador ----------

// La opción de cada uno, cuando votó otra que la del bloque.
function ownOptions(r: CardResult, variant: string | null, who: string[]): Block["options"] {
  const options: NonNullable<Block["options"]> = {};
  for (const v of r.variants) for (const m of v.names) if (v.id !== variant && who.includes(m)) options[m] = { variant: v.id };
  return Object.keys(options).length ? options : undefined;
}

// Los bloques de la recomendación: lo del grupo, los planes de subgrupo de cada uno y la opción que eligió cada uno.
// Los horarios se redondean a 15 minutos sin que nada se pise.
export function fromRecommendation(saved: SavedItinerary, ctx: Ctx): Block[] {
  const raw: Block[] = [];
  const visit = (v: Visit, date: string, who: string[] | null): Block => ({
    id: newId(),
    kind: "visita",
    date,
    start: v.start,
    minutes: v.end - v.start,
    card: v.r.card.id,
    variant: v.variant,
    who,
    ...(v.lunch ? { lunch: true } : {}),
  });
  for (const d of saved.general.days) {
    for (const e of d.entries)
      raw.push(e.kind === "almuerzo" ? { id: newId(), kind: "almuerzo", date: d.day.date, start: e.start, minutes: e.end - e.start, size: "normal", who: null } : visit(e, d.day.date, null));
    if (d.night) raw.push(visit(d.night, d.day.date, null));
  }
  // Lo que no tuvo quórum: un bloque por plan, con todos los que van.
  const sub = new Map<string, Block>();
  for (const m of ctx.members) {
    for (const d of saved.people[m]?.days ?? []) {
      for (const e of [...d.entries, ...(d.night ? [d.night] : [])]) {
        if (e.kind !== "visita" || !e.personal) continue;
        const key = `${e.r.card.id}|${d.day.date}|${e.start}`;
        if (!sub.has(key)) sub.set(key, visit(e, d.day.date, []));
        sub.get(key)!.who!.push(m);
      }
    }
  }
  raw.push(...sub.values());
  for (const b of raw) {
    const r = cardOf(ctx, b);
    const options = r ? ownOptions(r, b.variant ?? null, invited(ctx, b)) : undefined;
    if (options) b.options = options;
  }
  return settle(raw, ctx);
}

export function settle(blocks: Block[], ctx: Ctx): Block[] {
  const out: Block[] = [];
  for (const src of [...blocks].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)) {
    const b: Block = { ...src, minutes: Math.max(SNAP, snap(src.minutes)) };
    const r = cardOf(ctx, b);
    const slot = r ? slotFor(toItem(r, false, b.variant ?? null), ctx.weekday[b.date]) : undefined;
    let s = snap(b.start);
    const mates = out.filter((o) => o.date === b.date && shared(ctx, o, b, null).length > 0);
    const last = mates.reduce<Block | null>((x, o) => (!x || o.start + o.minutes > x.start + x.minutes ? o : x), null);
    // Lo que tiene hora fija (un show, un partido) no se corre.
    if (last && slot == null) {
      const place = [...mates].reverse().find((o) => posOf(ctx, o));
      const pos = posOf(ctx, b);
      const t = pos && place ? rawTravel(posOf(ctx, place)!, pos).minutes : 0;
      const need = last.start + last.minutes + (t > MIN_TRAVEL && place === last ? t : 0);
      if (s < need - SLACK) s = grid(need);
    }
    b.start = s;
    out.push(b);
  }
  return out;
}

// ---------- cambios ----------

export const patch = (blocks: Block[], id: string, fn: (b: Block) => Block) => blocks.map((b) => (b.id === id ? fn(b) : b));

// Una carta nueva en el plan. Si tuvo quórum va para todo el grupo; si no, para los que la votaron.
// Si ya está en el plan (blocks), la repetición es para los que no van a la otra, y para quien mira su plan.
// Si no falta nadie, va para los mismos y se elige a mano quiénes van.
export function newVisit(ctx: Ctx, cardId: string, date: string, start: number, viewer: string | null, blocks: Block[] = []): Block {
  const r = ctx.cards[cardId];
  const variant = r?.topVariant ?? null;
  const quorum = r?.category === "total" || r?.category === "match";
  const fans = ctx.members.filter((m) => r?.likers.includes(m) || m === viewer);
  const all = quorum || !fans.length ? ctx.members : fans;
  const going = new Set(blocks.filter((b) => b.kind === "visita" && b.card === cardId).flatMap((b) => goers(ctx, b)));
  const left = all.filter((m) => !going.has(m) || m === viewer);
  const names = left.length ? left : all;
  const who = names.length === ctx.members.length ? null : names;
  const options = r ? ownOptions(r, variant, who ?? ctx.members) : undefined;
  return { id: newId(), kind: "visita", date, start, minutes: r ? variantMinutes(r, variant) : 60, card: cardId, variant, who, ...(options ? { options } : {}) };
}

// Suma o saca a alguien de un bloque. Una visita del grupo a la que va la mitad o menos ya es un plan de subgrupo:
// así el PDF y la imagen la muestran aparte, con los que van, y no como algo de todos.
export function toggleWho(ctx: Ctx, b: Block, m: string): Block {
  if (b.who) {
    const who = b.who.includes(m) ? b.who.filter((p) => p !== m) : ctx.members.filter((p) => b.who!.includes(p) || p === m);
    // Sin nadie, una lista vacía se leería como "todo el grupo": queda como del grupo, sin ninguno.
    if (!who.length) return { ...b, who: null, out: [...ctx.members] };
    return { ...b, who: who.length === ctx.members.length ? null : who, out: undefined };
  }
  const out = b.out?.includes(m) ? b.out.filter((p) => p !== m) : [...(b.out ?? []), m];
  const next: Block = { ...b, out: out.length ? out : undefined };
  const left = invited(ctx, next);
  return b.kind === "visita" && left.length && left.length * 2 <= ctx.members.length ? { ...next, who: left, out: undefined } : next;
}

export const newLunch = (date: string, start: number): Block => ({ id: newId(), kind: "almuerzo", date, start, minutes: LUNCH.normal.minutes, size: "normal", who: null });
export const newOwn = (date: string, start: number): Block => ({ id: newId(), kind: "propio", date, start, minutes: 60, title: "", who: null });

// Dónde poner algo que se agrega sin arrastrarlo: después de lo último del grupo ese día.
export function fitStart(ctx: Ctx, blocks: Block[], date: string, minutes: number) {
  const a = availOf(ctx, date, null);
  let s = Math.max(9 * 60, a.from ?? 0);
  for (const b of blocks.filter((x) => x.date === date).sort((x, y) => x.start - y.start)) if (b.start < s + minutes && b.start + b.minutes > s) s = b.start + b.minutes;
  return Math.min(Math.ceil(s / SNAP) * SNAP, 24 * 60 - SNAP);
}

// Lo que tiene algún voto a favor y no está en el plan, primero lo que tuvo quórum.
export function unplaced(ctx: Ctx, blocks: Block[]): CardResult[] {
  const used = new Set(blocks.map((b) => b.card));
  const quorum = (r: CardResult) => Number(r.category === "total" || r.category === "match");
  return Object.values(ctx.cards)
    .filter((r) => r.likes > 0 && !used.has(r.card.id))
    .sort((a, b) => quorum(b) - quorum(a) || b.score - a.score || a.card.name.localeCompare(b.card.name));
}

// Lo que ya está en el plan, para poder ponerlo otra vez (por ejemplo, el mismo lugar en dos días para gente distinta).
export function placed(ctx: Ctx, blocks: Block[]): CardResult[] {
  const used = new Set(blocks.filter((b) => b.kind === "visita" && b.card).map((b) => b.card as string));
  return [...used]
    .map((id) => ctx.cards[id])
    .filter((r): r is CardResult => !!r)
    .sort((a, b) => a.card.name.localeCompare(b.card.name));
}

export function stamp(log: LogEntry[], by: string | null, text: string): LogEntry[] {
  const now = new Date().toISOString();
  // Varios retoques seguidos a lo mismo quedan como un solo renglón.
  if (log[0] && log[0].by === by && log[0].text === text && Date.now() - Date.parse(log[0].at) < 60_000) return [{ ...log[0], at: now }, ...log.slice(1)];
  return [{ by, at: now, text }, ...log].slice(0, 40);
}

// ---------- la agenda: columnas para lo que se superpone ----------

export type Placed<T> = T & { s: number; e: number; col: number; cols: number };

export function layout<T extends { s: number; e: number; fixed?: boolean }>(items: T[]): Placed<T>[] {
  const sorted = [...items].sort((a, b) => a.s - b.s || Number(!!b.fixed) - Number(!!a.fixed) || b.e - a.e).map((it) => ({ ...it, col: 0, cols: 1 }));
  let cluster: Placed<T>[] = [];
  let end = -1;
  const flush = () => {
    const ends: number[] = [];
    for (const it of cluster) {
      let c = ends.findIndex((x) => x <= it.s);
      if (c < 0) c = ends.push(0) - 1;
      ends[c] = it.e;
      it.col = c;
    }
    for (const it of cluster) it.cols = ends.length;
    cluster = [];
  };
  for (const it of sorted) {
    if (cluster.length && it.s >= end) flush();
    cluster.push(it);
    end = Math.max(end, it.e);
  }
  flush();
  return sorted;
}

// ---------- lo que llega al servidor ----------

const int = (x: unknown) => (typeof x === "number" && Number.isInteger(x) ? x : null);

// Deja solo lo que es un bloque válido para esos días y esa gente. null si algo no cierra.
export function cleanBlocks(input: unknown, dates: string[], members: string[]): Block[] | null {
  if (!Array.isArray(input) || input.length > 400) return null;
  const names = (v: unknown) => (Array.isArray(v) ? members.filter((m) => v.includes(m)) : []);
  const seen = new Set<string>();
  const out: Block[] = [];
  for (const x of input) {
    if (!x || typeof x !== "object") return null;
    const b = x as Record<string, unknown>;
    const start = int(b.start);
    const minutes = int(b.minutes);
    if (b.kind !== "visita" && b.kind !== "almuerzo" && b.kind !== "propio") return null;
    if (typeof b.id !== "string" || !/^[a-z0-9]{1,16}$/i.test(b.id) || seen.has(b.id)) return null;
    if (typeof b.date !== "string" || !dates.includes(b.date)) return null;
    if (start === null || start < 0 || start > 24 * 60 || minutes === null || minutes < 5 || minutes > 16 * 60) return null;
    seen.add(b.id);
    const block: Block = { id: b.id, kind: b.kind, date: b.date, start, minutes };
    if (b.manual === true) block.manual = true;
    if (b.kind === "visita") {
      if (typeof b.card !== "string" || !b.card || b.card.length > 80) return null;
      block.card = b.card;
      block.variant = typeof b.variant === "string" ? b.variant.slice(0, 60) : null;
      if (b.lunch === true) block.lunch = true;
    }
    if (b.kind === "almuerzo") block.size = typeof b.size === "string" && b.size in LUNCH ? (b.size as LunchSize) : "normal";
    if (b.kind === "propio") block.title = typeof b.title === "string" ? b.title.trim().slice(0, 60) : "";
    const note = cleanNote(b.note, BLOCK_NOTE_MAX);
    if (note) block.note = note;
    const who = names(b.who);
    block.who = who.length ? who : null;
    const away = names(b.out);
    if (away.length) block.out = away;
    if (b.options && typeof b.options === "object") {
      const options: NonNullable<Block["options"]> = {};
      for (const m of members) {
        const o = (b.options as Record<string, unknown>)[m];
        if (!o || typeof o !== "object") continue;
        const { variant, minutes: own } = o as Record<string, unknown>;
        const clean: { variant?: string | null; minutes?: number } = {};
        if (typeof variant === "string") clean.variant = variant.slice(0, 60);
        else if (variant === null) clean.variant = null;
        const n = int(own);
        if (n !== null && n >= 5 && n <= 16 * 60) clean.minutes = n;
        if (Object.keys(clean).length) options[m] = clean;
      }
      if (Object.keys(options).length) block.options = options;
    }
    out.push(block);
  }
  return out;
}

export function cleanLog(input: unknown, members: string[]): LogEntry[] {
  if (!Array.isArray(input)) return [];
  const out: LogEntry[] = [];
  for (const x of input.slice(0, 40)) {
    if (!x || typeof x !== "object") continue;
    const { by, at, text } = x as Record<string, unknown>;
    if (typeof text !== "string" || typeof at !== "string" || Number.isNaN(Date.parse(at))) continue;
    out.push({ by: typeof by === "string" && members.includes(by) ? by : null, at: new Date(at).toISOString(), text: text.slice(0, 160) });
  }
  return out;
}

export const cleanName = (x: unknown) => (typeof x === "string" ? x.trim().replace(/\s+/g, " ").slice(0, 40) : "");

// ---------- el borrador con la forma del itinerario del armador (para la imagen del día y el PDF) ----------

export function toItinerary(ctx: Ctx, blocks: Block[], viewer: string | null): Itinerary {
  let cost = 0;
  const days = ctx.city.days.map((day): ItineraryDay => {
    const a = availOf(ctx, day.date, viewer);
    const today = blocks.filter((b) => b.date === day.date).sort((x, y) => x.start - y.start);
    const mine = today.filter((b) => (viewer ? attends(ctx, b, viewer) : !b.who && goers(ctx, b).length > 0));
    const visit = (b: Block, r: CardResult, who: string | null): Visit => {
      const variant = variantFor(b, who);
      const eff = effective(r.card, variant);
      const pr = previous(ctx, blocks, b, who);
      const notes = notesOf(ctx, b);
      return {
        kind: "visita",
        r,
        variant,
        variantLabel: eff.label,
        start: b.start,
        end: endFor(ctx, b, who),
        travel: pr && pr.travel.minutes > MIN_TRAVEL ? pr.travel : null,
        ...(b.lunch ? { lunch: true } : {}),
        ...(b.who && who ? { personal: invited(ctx, b).filter((m) => m !== who) } : {}),
        ...(notes.length ? { notes } : {}),
      };
    };
    let near: string | null = null;
    const entries: Entry[] = [];
    for (const b of mine) {
      if (b.kind !== "visita") {
        const notes = notesOf(ctx, b);
        const own = b.kind === "propio" ? { own: b.title || "Bloque propio" } : {};
        entries.push({ kind: "almuerzo", start: b.start, end: endFor(ctx, b, viewer), near: b.kind === "almuerzo" ? near : null, ...own, ...(notes.length ? { notes } : {}) });
        continue;
      }
      const r = cardOf(ctx, b);
      if (!r) continue;
      const v = visit(b, r, viewer);
      cost += effective(r.card, v.variant).price.amount ?? 0;
      near = r.card.name;
      entries.push(v);
    }
    // En el del grupo, lo que hace solo una parte: va aparte, con los que van.
    const splits: Split[] = [];
    if (!viewer)
      for (const b of today) {
        const r = b.who ? cardOf(ctx, b) : null;
        const who = goers(ctx, b);
        if (r && who.length) splits.push({ start: b.start, end: b.start + b.minutes, plans: [{ v: visit(b, r, null), who, night: false }], free: [] });
      }
    const fixed = fixedFor(ctx, day.date, viewer).flatMap((f) => f.items);
    const start = entries[0]?.start ?? Math.max(9 * 60, a.from ?? 0);
    const end = entries.reduce((x, e) => Math.max(x, e.end), start);
    return { day, start, end, entries, night: null, freeMinutes: 0, ...(viewer && a.away ? { away: true } : {}), ...(splits.length ? { splits } : {}), ...(fixed.length ? { fixed } : {}) };
  });
  const group = new Set(blocks.filter((b) => b.kind === "visita" && !b.who).map((b) => b.card));
  return { person: viewer, source: "votos", days, leftovers: [], mineLeftovers: [], cost, core: group.size, coreScheduled: group.size, extras: blocks.filter((b) => b.kind === "visita" && b.who && (!viewer || b.who.includes(viewer))).length };
}

// ---------- cuánto sale ----------

// Lo que se paga en una visita: la entrada de cada uno según la opción con la que va.
// prices: cuántos pagan cada precio (no todos van con la misma opción), del más caro al más barato.
export type CostLine = { id: string; date: string; start: number; card: CardResult; label: string; prices: { amount: number; count: number }[]; who: string[]; total: number };
export type Costs = {
  lines: CostLine[]; // lo que tiene precio (o no se sabe cuánto sale), en el orden del viaje
  perPerson: Record<string, number>;
  total: number;
  unknown: number; // cuántas visitas no tienen el precio cargado
};

// Las entradas del plan: del grupo entero (cada uno paga lo suyo) o de una persona. No cuenta comida ni transporte.
export function costs(ctx: Ctx, blocks: Block[], viewer: string | null): Costs {
  const perPerson: Record<string, number> = Object.fromEntries((viewer ? [viewer] : ctx.members).map((m) => [m, 0]));
  const lines: CostLine[] = [];
  let unknown = 0;
  for (const b of [...blocks].sort((x, y) => x.date.localeCompare(y.date) || x.start - y.start)) {
    const r = cardOf(ctx, b);
    if (!r) continue;
    const who = viewer ? (attends(ctx, b, viewer) ? [viewer] : []) : goers(ctx, b);
    if (!who.length) continue;
    const main = effective(r.card, variantFor(b, viewer));
    let total = 0;
    let missing = false;
    const count = new Map<number, number>();
    for (const m of who) {
      const amount = effective(r.card, variantFor(b, m)).price.amount;
      if (amount == null) missing = true;
      else {
        total += amount;
        perPerson[m] = (perPerson[m] ?? 0) + amount;
        count.set(amount, (count.get(amount) ?? 0) + 1);
      }
    }
    if (missing) unknown++;
    const prices = [...count].map(([amount, n]) => ({ amount, count: n })).sort((x, y) => y.amount - x.amount);
    if (total > 0 || missing) lines.push({ id: b.id, date: b.date, start: b.start, card: r, label: main.label ?? main.price.label, prices, who, total });
  }
  return { lines, perPerson, total: Object.values(perPerson).reduce((x, y) => x + y, 0), unknown };
}
