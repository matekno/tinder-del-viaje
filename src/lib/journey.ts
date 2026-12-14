// El viaje real de cada uno, día por día: dónde duerme, cómo se mueve y qué falta cargar.
// Sale de data/viaje.json (estadías y traslados). No depende de los votos.
import { minutesLabel } from "./ui";

// reserva: se vio la reserva o el pasaje. cronograma: lo dice el cronograma del grupo, sin comprobante. pere: lo cargó Pere en el mazo.
export type Source = "reserva" | "cronograma" | "pere";
// wait: minutos en esa terminal (antes de salir: control y embarque; al llegar: migraciones y valijas).
// access: minutos entre el alojamiento y esa terminal. Si faltan, se usa lo de siempre para ese transporte (schedule.ts).
export type Moment = { date: string | null; time: string | null; place?: string | null; wait?: number; access?: number };

export type Stay = {
  id: string;
  place: string;
  city: string | null;
  lodging?: { name: string; address: string | null; lat?: number; lng?: number };
  who: string[];
  with?: string; // alguien de afuera del grupo
  in: Moment;
  out: Moment;
  source: Source;
  note?: string;
};

export type Leg = {
  id: string;
  from: string;
  to: string;
  mode: "avion" | "bus" | "tren" | null;
  carrier?: string;
  overnight?: boolean;
  who: string[];
  depart: Moment;
  arrive: Moment;
  source: Source;
  note?: string;
};

export type Journey = { version: number; updated: string; members: string[]; stays: Stay[]; legs: Leg[]; pending: string[] };

export type DayEvent =
  | { kind: "sale" | "llega"; time: string | null; place: string; leg: Leg }
  // early: ese día se van antes del límite del check-out.
  | { kind: "entrada" | "salida"; time: string; place: string; stay: Stay; early?: boolean }
  | { kind: "espera"; text: string }
  | { kind: "falta"; text: string };

export type Night = { kind: "alojamiento"; stay: Stay } | { kind: "viaje"; leg: Leg } | { kind: "falta"; place: string | null };

export type Block =
  | { kind: "dia"; date: string; events: DayEvent[]; night: Night | null }
  // Varios días seguidos sin movimientos, durmiendo en el mismo lugar.
  | { kind: "quietos"; from: string; to: string; night: Night };

export type MemberJourney = { blocks: Block[]; places: string[]; missing: number };

const HOME = "Buenos Aires";
const LONG_WAIT = 120;

const min = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export function nextDate(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export const VEHICLE: Record<NonNullable<Leg["mode"]>, string> = { avion: "el avión", bus: "el bus", tren: "el tren" };

type Anchor = Extract<DayEvent, { kind: "sale" | "llega" | "entrada" | "salida" }>;

// Ordena lo que pasa en un día. Lo que no tiene hora va justo antes de lo primero que pasa en su destino.
function orderDay(events: Anchor[]): Anchor[] {
  const rank = { llega: 0, salida: 1, entrada: 2, sale: 3 };
  const timed = events.filter((e) => e.time).sort((a, b) => min(a.time!) - min(b.time!) || rank[a.kind] - rank[b.kind]);
  // El check-out es un límite: si ese día salen antes, va justo antes de esa salida.
  for (const out of timed.filter((e) => e.kind === "salida")) {
    const leave = timed.find((e) => e.kind === "sale" && e.place === out.place && min(e.time!) < min(out.time!));
    if (!leave || out.kind !== "salida") continue;
    timed.splice(timed.indexOf(out), 1);
    timed.splice(timed.indexOf(leave), 0, { ...out, early: true });
  }
  for (const e of events.filter((x) => !x.time)) {
    if (e.kind !== "sale" && e.kind !== "llega") continue;
    const at = timed.findIndex((x) => x.time && (x.kind === "entrada" || x.kind === "sale") && x.place === e.leg.to);
    if (at >= 0) timed.splice(at, 0, e);
    else timed.push(e);
  }
  return timed;
}

export function memberJourney(journey: Journey, member: string): MemberJourney {
  const stays = journey.stays.filter((s) => s.who.includes(member) && s.in.date && s.out.date);
  const legs = journey.legs.filter((l) => l.who.includes(member) && (l.depart.date || l.arrive.date));

  const byDate = new Map<string, Anchor[]>();
  const add = (date: string, e: Anchor) => byDate.set(date, [...(byDate.get(date) ?? []), e]);
  for (const l of legs) {
    add(l.depart.date ?? l.arrive.date!, { kind: "sale", time: l.depart.time, place: l.from, leg: l });
    add(l.arrive.date ?? l.depart.date!, { kind: "llega", time: l.arrive.time, place: l.to, leg: l });
  }
  for (const s of stays) {
    if (s.in.time) add(s.in.date!, { kind: "entrada", time: s.in.time, place: s.place, stay: s });
    if (s.out.time) add(s.out.date!, { kind: "salida", time: s.out.time, place: s.place, stay: s });
  }

  const dates = [...byDate.keys(), ...stays.flatMap((s) => [s.in.date!, s.out.date!])].sort();
  if (!dates.length) return { blocks: [], places: [], missing: 0 };
  const first = dates[0];
  const last = dates[dates.length - 1];

  const nightOf = (date: string, here: string | null): Night => {
    const stay = stays.filter((s) => s.in.date! <= date && date < s.out.date!).sort((a, b) => b.in.date!.localeCompare(a.in.date!))[0];
    if (stay) return { kind: "alojamiento", stay };
    const leg = legs.find((l) => l.depart.date && l.arrive.date && l.depart.date <= date && date < l.arrive.date);
    return leg ? { kind: "viaje", leg } : { kind: "falta", place: here };
  };

  const blocks: Block[] = [];
  const places: string[] = [];
  const visit = (place: string) => {
    if (place !== HOME && places[places.length - 1] !== place) places.push(place);
  };
  let here: string | null = null;
  let missing = 0;

  for (let date = first; date <= last; date = nextDate(date)) {
    const ordered = orderDay(byDate.get(date) ?? []);
    const events: DayEvent[] = [];
    const gap = (to: string) => {
      if (!here || here === to) return;
      events.push({ kind: "falta", text: `Falta cargar el traslado de ${here} a ${to}.` });
      missing++;
    };

    ordered.forEach((e, i) => {
      if (e.kind !== "llega") gap(e.place);
      if (date === first && i === 0 && !(e.kind === "sale" && e.place === HOME)) {
        events.push({ kind: "falta", text: `Falta cargar la ida hasta ${e.place}.` });
        missing++;
      }
      events.push(e);
      here = e.place;
      if (e.kind === "sale" && !e.time) missing++;

      // Ratos largos sin alojamiento: después de un check-out, o entre que llegan y pueden entrar.
      if (e.kind === "salida" && !e.early) {
        const next = ordered.slice(i + 1).find((x) => x.kind === "sale" || x.kind === "entrada");
        const wait = next?.time ? min(next.time) - min(e.time) : 0;
        // Antes de un vuelo hay que llegar al aeropuerto: dos o tres horas no son tiempo libre.
        const flight = next?.kind === "sale" && next.leg.mode === "avion";
        if (next && wait >= (flight ? 2 * LONG_WAIT : LONG_WAIT))
          events.push({
            kind: "espera",
            text: `${minutesLabel(wait)} con las valijas hasta ${next.kind === "sale" ? `que sale ${next.leg.mode ? VEHICLE[next.leg.mode] : "el viaje"}` : "el check-in"}.`,
          });
      }
      const next = ordered[i + 1];
      if (e.kind === "llega" && e.time && next?.kind === "entrada" && next.place === e.place) {
        const wait = min(next.time) - min(e.time);
        if (wait >= LONG_WAIT) events.push({ kind: "espera", text: `${minutesLabel(wait)} hasta poder entrar al alojamiento.` });
      }
    });

    let night: Night | null = null;
    if (date < last) {
      night = nightOf(date, here);
      if (night.kind === "alojamiento") {
        if (date === first && !ordered.length) {
          events.push({ kind: "falta", text: `Falta cargar la ida hasta ${night.stay.place}.` });
          missing++;
        } else gap(night.stay.place);
        here = night.stay.place;
        visit(here);
      }
      if (night.kind === "falta") missing++;
    } else if (here !== HOME) {
      events.push({ kind: "falta", text: `Falta cargar la vuelta desde ${here}.` });
      missing++;
    }

    const prev = blocks[blocks.length - 1];
    if (!events.length && night) {
      if (prev?.kind === "quietos" && sameNight(prev.night, night)) prev.to = date;
      else blocks.push({ kind: "quietos", from: date, to: date, night });
    } else blocks.push({ kind: "dia", date, events, night });
  }
  return { blocks, places, missing };
}

function sameNight(a: Night, b: Night) {
  if (a.kind === "alojamiento" && b.kind === "alojamiento") return a.stay.id === b.stay.id;
  if (a.kind === "falta" && b.kind === "falta") return a.place === b.place;
  return false;
}

// Los del grupo que comparten una estadía o un traslado con esa persona.
export function companions(who: string[], member: string) {
  return who.filter((m) => m !== member);
}
