// Los días de cada ciudad salen del viaje real (data/viaje.json): desde qué hora se puede pasear el día que llegan,
// hasta qué hora el día que se van, y quiénes están cada día. Así el itinerario no depende de horarios cargados a mano.
import { VEHICLE, nextDate, type Journey, type Leg, type Stay } from "./journey";
import type { City, CityDay, Weekday } from "./types";
import { joinEs, minutesLabel } from "./ui";

const DAY_START = 9 * 60;
const DAY_END = 19 * 60;
const MIN_WINDOW = 120; // con menos de dos horas no se cuenta como día de paseo
// Los márgenes de un traslado, en minutos. before: cuánto antes hay que estar en la terminal (3 h en cualquier vuelo
// internacional; para buses y trenes, lo que piden las empresas). exit: lo que se tarda en salir al llegar (migraciones,
// valijas). access: el viaje entre el alojamiento y la terminal. Cada tramo puede pisarlos en data/viaje.json.
const MARGINS = {
  avion: { before: 180, exit: 60, access: 60 },
  bus: { before: 20, exit: 10, access: 30 },
  tren: { before: 20, exit: 10, access: 30 },
};
const DROP = 15; // dejar las valijas en el alojamiento
const NIGHT_DEPARTURE = 23 * 60; // si salen después de las 23 todavía hay plan de noche
const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
const fmt = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function legMargins(leg: Leg) {
  const d = MARGINS[leg.mode ?? "bus"];
  return {
    before: leg.depart.wait ?? d.before,
    toTerminal: leg.depart.access ?? d.access,
    exit: leg.arrive.wait ?? d.exit,
    fromTerminal: leg.arrive.access ?? d.access,
  };
}

type Win = {
  from: number;
  to: number;
  limit: number | null; // a esa hora tienen que estar listos para irse
  ready: number | null; // desde cuándo está para pasear el día que llega, sin redondear
  out: number | null; // a qué hora sale del alojamiento para el traslado, sin redondear
  night: boolean;
  arrive: Leg | null;
  leave: Leg | null;
  entering: Stay | null;
  leaving: Stay | null;
};

// La ventana de una persona en una ciudad un día: null si ese día no está.
function memberDay(journey: Journey, cityId: string, member: string, date: string): Win | null {
  const mine = journey.stays.filter((s) => s.city === cityId && s.who.includes(member) && s.in.date && s.out.date);
  const today = mine.filter((s) => s.in.date! <= date && date <= s.out.date!);
  if (!today.length) return null;
  const place = today[0].place;
  const legs = journey.legs.filter((l) => l.who.includes(member));
  const arrive = legs.find((l) => l.to === place && (l.arrive.date ?? l.depart.date) === date) ?? null;
  const leave = legs.find((l) => l.from === place && (l.depart.date ?? l.arrive.date) === date) ?? null;
  const sleptHere = mine.some((s) => s.in.date! < date && date <= s.out.date!);
  const sleepsHere = mine.some((s) => s.in.date! <= date && date < s.out.date!);
  const entering = today.find((s) => s.in.date === date) ?? null;
  const leaving = today.find((s) => s.out.date === date) ?? null;

  let ready: number | null = null;
  if (arrive?.arrive.time) {
    const g = legMargins(arrive);
    ready = toMin(arrive.arrive.time) + g.exit + g.fromTerminal + DROP;
  }
  // Sin hora de llegada, lo seguro es el check-in.
  else if (arrive || !sleptHere) ready = toMin(entering?.in.time ?? "12:00");
  const from = Math.max(DAY_START, ready === null ? DAY_START : Math.ceil(ready / 30) * 30);

  let out: number | null = null;
  if (leave?.depart.time) {
    const g = legMargins(leave);
    out = toMin(leave.depart.time) - g.before - g.toTerminal;
  }
  // Sin hora de salida no se puede contar con esa persona ese día.
  const limit = out !== null ? Math.floor(out / 30) * 30 : leave ? DAY_START : null;
  const to = Math.max(from, Math.min(DAY_END, limit ?? DAY_END));

  const night = sleepsHere || (!!leave?.depart.time && toMin(leave.depart.time) >= NIGHT_DEPARTURE);
  return { from, to, limit, ready, out, night, arrive, leave, entering, leaving };
}

const usable = (w: Win | null): w is Win => !!w && w.to - w.from >= MIN_WINDOW;

function travelNote(w: Win) {
  const parts: string[] = [];
  if (w.arrive) {
    const l = w.arrive;
    parts.push(`Llegan${l.arrive.time ? ` a las ${l.arrive.time}` : ""}${l.mode ? ` en ${VEHICLE[l.mode].replace(/^el /, "")}` : ""} desde ${l.from}${l.arrive.time ? "" : " (hora a confirmar)"}.`);
  }
  const moving = w.entering && w.leaving && !w.arrive && !w.leave;
  if (moving) {
    const where = w.entering!.lodging?.address ? ` en ${w.entering!.lodging.address.split(",")[0]}` : "";
    if (w.leaving!.out.time && w.entering!.in.time) parts.push(`Cambio de alojamiento: check-out hasta las ${w.leaving!.out.time} y check-in desde las ${w.entering!.in.time}${where}.`);
    else parts.push("Cambio de alojamiento.");
  } else {
    if (w.entering?.in.time) parts.push(`Check-in desde las ${w.entering.in.time}.`);
    if (w.leaving?.out.time) parts.push(`Check-out hasta las ${w.leaving.out.time}${w.leave ? " (dejar las valijas)" : ""}.`);
  }
  if (w.leave) {
    const l = w.leave;
    parts.push(l.depart.time ? `A las ${l.depart.time} sale ${l.mode ? VEHICLE[l.mode] : "el viaje"} a ${l.to}.` : `Se van a ${l.to} (hora a confirmar).`);
  }
  return parts;
}

// Los que ese día llegan o se van por su cuenta: "Rapo se va a Berlín a las 13:30."
function othersNote(wins: Record<string, Win | null>, others: string[]) {
  const byLeg = new Map<string, { leg: Leg; leaving: boolean; who: string[] }>();
  for (const m of others) {
    const w = wins[m];
    const leg = w?.leave ?? w?.arrive;
    if (!w || !leg) continue;
    const k = `${leg.id}:${w.leave ? "s" : "l"}`;
    if (!byLeg.has(k)) byLeg.set(k, { leg, leaving: !!w.leave, who: [] });
    byLeg.get(k)!.who.push(m);
  }
  return [...byLeg.values()].map(({ leg, leaving, who }) => {
    const many = who.length > 1;
    const time = leaving ? leg.depart.time : leg.arrive.time;
    const when = time ? ` a las ${time}` : " (hora a confirmar)";
    return leaving ? `${joinEs(who)} ${many ? "se van" : "se va"} a ${leg.to}${when}.` : `${joinEs(who)} ${many ? "llegan" : "llega"}${when}.`;
  });
}

// Quiénes pasan por una ciudad según las estadías cargadas (en el orden del grupo).
export function scheduleVoters(journey: Journey, cityId: string): string[] | null {
  const stays = journey.stays.filter((s) => s.city === cityId);
  if (!stays.length) return null;
  return journey.members.filter((m) => stays.some((s) => s.who.includes(m)));
}

// Los días de paseo de una ciudad. null si la ciudad no está en el viaje cargado (se usan los del mazo).
export function cityDays(journey: Journey, city: City): CityDay[] | null {
  const stays = journey.stays.filter((s) => s.city === city.id && s.in.date && s.out.date);
  const voters = scheduleVoters(journey, city.id);
  if (!stays.length || !voters) return null;
  const first = stays.map((s) => s.in.date!).sort()[0];
  const last = stays.map((s) => s.out.date!).sort().reverse()[0];
  const tips = new Map(city.days.map((d) => [d.date, d.note]));

  const days: CityDay[] = [];
  for (let date = first; date <= last; date = nextDate(date)) {
    const wins = Object.fromEntries(voters.map((m) => [m, memberDay(journey, city.id, m, date)]));
    const around = voters.filter((m) => usable(wins[m]));
    const nighters = voters.filter((m) => wins[m]?.night);
    if (!around.length && !nighters.length) continue;

    // La ventana del día es la de la mayoría de los que están (los que llegan y se van juntos).
    const count = new Map<string, string[]>();
    for (const m of around) {
      const x = wins[m]!;
      const k = `${x.from}-${x.to}-${x.arrive?.id ?? ""}-${x.leave?.id ?? ""}`;
      count.set(k, [...(count.get(k) ?? []), m]);
    }
    const main = [...count.values()].sort((a, b) => b.length - a.length || wins[b[0]]!.to - wins[b[0]]!.from - (wins[a[0]]!.to - wins[a[0]]!.from))[0] ?? [];
    const w = main.length ? wins[main[0]]! : null;
    const from = w?.from ?? DAY_END;
    const to = w?.to ?? DAY_END;
    // Están para el plan del grupo los que comparten al menos dos horas de esa ventana.
    const present = around.filter((m) => Math.min(to, wins[m]!.to) - Math.max(from, wins[m]!.from) >= MIN_WINDOW);
    const group = main.length ? main : nighters;
    const canNight = group.filter((m) => wins[m]?.night).length * 2 > group.length;

    // Si esa noche la mayoría duerme en otro alojamiento, la vuelta es ahí.
    const bed = stays.filter((s) => s.in.date! <= date && date < s.out.date!).sort((a, b) => b.who.length - a.who.length)[0]?.lodging;

    const notes = [...(w ? travelNote(w) : []), ...othersNote(wins, voters.filter((m) => !main.includes(m))), tips.get(date) ?? ""].filter(Boolean);
    days.push({
      date,
      weekday: WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()],
      kind: w?.arrive ? "llegada" : w?.leave || (w && !w.night) ? "salida" : "completo",
      hours: Math.round((to - from) / 60),
      from: fmt(from),
      to: fmt(to),
      ...(w?.limit != null ? { limit: fmt(w.limit) } : {}),
      ...(canNight ? {} : { no_night: true }),
      ...(notes.length ? { note: notes.join(" ") } : {}),
      present,
      people: Object.fromEntries(voters.map((m) => [m, wins[m] ? { from: fmt(wins[m]!.from), to: fmt(wins[m]!.to), night: wins[m]!.night } : null])),
      ...(bed?.lat != null && bed.lng != null ? { sleep: { lat: bed.lat, lng: bed.lng, address: bed.address ?? "" } } : {}),
    });
  }
  return days;
}

// La ciudad con sus días y sus votantes según el viaje real.
export function withSchedule(journey: Journey, city: City): City {
  const days = cityDays(journey, city);
  const voters = scheduleVoters(journey, city.id);
  return days && voters ? { ...city, days, voters } : city;
}

// ---------- La agenda del editor: quién está a cada hora y los traslados como bloques fijos ----------

// from: desde qué hora está para pasear (el día que llega). until: a qué hora sale para el traslado.
// away: ese día no se puede contar con esa persona. early, late y why dicen por qué.
export type Avail = { from?: number; until?: number; away?: boolean; early?: string; late?: string; why?: string };
export type FixedItem = { start: number; end: number; icon: string; label: string };
// main: es el traslado de la mayoría de los que están ese día (en el plan del grupo va como bloque; si no, como una marca).
export type Fixed = { id: string; date: string; who: string[]; main: boolean; title: string; mark: string; items: FixedItem[]; why: string[] };
export type Mark = { date: string; at: number; label: string; who: string[] };
// start: dónde amanecen. home: dónde duermen esa noche.
export type AgendaDay = { date: string; avail: Record<string, Avail>; group: Avail; start: [number, number]; home: [number, number] };
export type Agenda = { days: Record<string, AgendaDay>; fixed: Fixed[]; marks: Mark[] };

const TERMINAL = { avion: "el aeropuerto", bus: "la terminal", tren: "la estación" };
const TO = { avion: "al aeropuerto", bus: "a la terminal", tren: "a la estación" };
const FROM = { avion: "Del aeropuerto", bus: "De la terminal", tren: "De la estación" };
const ICON = { avion: "✈️", bus: "🚌", tren: "🚆" };

// El nombre de la terminal, entre paréntesis: "London Stansted (STN)" -> " (London Stansted)", "Paris (Bercy Seine)" -> " (Bercy Seine)".
function terminal(m: { place?: string | null }) {
  const text = m.place?.split(",")[0].trim();
  if (!text) return "";
  const inside = text.match(/\(([^)]+)\)/)?.[1] ?? "";
  const outside = text.replace(/\s*\([^)]*\)/, "").trim();
  const name = inside && !/^[A-Z]{3}$/.test(inside) && !/^stop\b/i.test(inside) ? inside : outside;
  return name ? ` (${name})` : "";
}

export function cityAgenda(journey: Journey, city: City): Agenda {
  const voters = city.voters ?? journey.members;
  const base: [number, number] = [city.base.lat, city.base.lng];
  const stays = journey.stays.filter((s) => s.city === city.id && s.in.date && s.out.date);
  const spot = (s?: Stay): [number, number] => (s?.lodging?.lat != null && s.lodging.lng != null ? [s.lodging.lat, s.lodging.lng] : base);
  const biggest = (xs: Stay[]) => [...xs].sort((a, b) => b.who.length - a.who.length)[0];
  const agenda: Agenda = { days: {}, fixed: [], marks: [] };

  for (const day of city.days) {
    const date = day.date;
    const avail: Record<string, Avail> = {};
    const moves = new Map<string, { leg: Leg; leaving: boolean; who: string[] }>();
    for (const m of voters) {
      // Sin el viaje cargado para esta ciudad se asume que están todos, todo el día.
      if (!day.people) {
        avail[m] = {};
        continue;
      }
      const w = memberDay(journey, city.id, m, date);
      if (!w) {
        avail[m] = { away: true, why: `ese día no está en ${city.name}` };
        continue;
      }
      const a: Avail = {};
      if (w.leave && w.out === null) Object.assign(a, { away: true, why: `ese día se va a ${w.leave.to} y falta cargar a qué hora` });
      if (w.ready !== null) {
        a.from = Math.ceil(w.ready / 15) * 15;
        a.early = w.arrive?.arrive.time
          ? `antes de las ${fmt(a.from)} no se puede: el viaje llega a las ${w.arrive.arrive.time}`
          : `antes de las ${fmt(a.from)} no se puede: es el día que llegan y lo seguro es contar desde el check-in`;
      }
      if (w.leave && w.out !== null) {
        a.until = Math.floor(w.out / 15) * 15;
        a.late = `desde las ${fmt(a.until)} no se puede: es la hora de salir para ${TERMINAL[w.leave.mode ?? "bus"]}`;
      }
      avail[m] = a;
      for (const [leg, leaving] of [
        [w.arrive, false],
        [w.leave, true],
      ] as const) {
        if (!leg || !(leaving ? leg.depart.time : leg.arrive.time)) continue;
        const k = `${leg.id}:${leaving ? "sale" : "llega"}`;
        if (!moves.has(k)) moves.set(k, { leg, leaving, who: [] });
        moves.get(k)!.who.push(m);
      }
    }

    // La disponibilidad "del grupo" es la de la mayoría de los que están ese día.
    const around = voters.filter((m) => !avail[m].away);
    const sets = new Map<string, string[]>();
    for (const m of around) {
      const k = `${avail[m].from ?? ""}|${avail[m].until ?? ""}`;
      sets.set(k, [...(sets.get(k) ?? []), m]);
    }
    const main = [...sets.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    const group: Avail = main.length ? avail[main[0]] : { away: true, why: "ese día no hay nadie" };

    for (const { leg, leaving, who } of moves.values()) {
      const g = legMargins(leg);
      const mode = leg.mode ?? "bus";
      const icon = ICON[mode];
      const vehicle = VEHICLE[mode];
      const many = who.length > 1;
      const items: FixedItem[] = [];
      const why: string[] = [];
      let title: string;
      let mark: string;
      if (leaving) {
        const t = toMin(leg.depart.time!);
        const out = Math.floor((t - g.before - g.toTerminal) / 15) * 15;
        items.push({ start: out, end: t - g.before, icon: "🚇", label: `Viaje ${TO[mode]}${terminal(leg.depart)}` });
        items.push({ start: t - g.before, end: t, icon, label: `En ${TERMINAL[mode]} (${minutesLabel(g.before)} antes)` });
        title = `${joinEs(who)} ${many ? "se van" : "se va"} a ${leg.to}`;
        mark = `${icon} ${joinEs(who)} ${many ? "salen" : "sale"} para ${TERMINAL[mode]}`;
        why.push(`Sale ${vehicle} a las ${leg.depart.time}${terminal(leg.depart)}.`);
        why.push(`− ${minutesLabel(g.before)} antes ahí: hay que estar a las ${fmt(t - g.before)}.`);
        why.push(`− ${minutesLabel(g.toTerminal)} de viaje desde el alojamiento: salir a las ${fmt(t - g.before - g.toTerminal)}.`);
      } else {
        const t = toMin(leg.arrive.time!);
        const walk = t + g.exit;
        const door = walk + g.fromTerminal;
        items.push({
          start: t,
          end: walk,
          icon: mode === "avion" ? "🛂" : icon,
          label: mode === "avion" ? (g.exit >= 60 ? "Migraciones y valijas" : "Bajar y buscar las valijas") : `Bajar ${mode === "tren" ? "del tren" : "del bus"}`,
        });
        items.push({ start: walk, end: door, icon: "🚇", label: `${FROM[mode]}${terminal(leg.arrive)} al alojamiento` });
        items.push({ start: door, end: door + DROP, icon: "🧳", label: "Dejar las valijas" });
        title = `${joinEs(who)} ${many ? "llegan" : "llega"} a ${city.name}`;
        mark = `${icon} ${joinEs(who)} ${many ? "llegan" : "llega"} a las ${leg.arrive.time}`;
        why.push(`Llega ${vehicle} a las ${leg.arrive.time}${terminal(leg.arrive)}.`);
        why.push(`+ ${minutesLabel(g.exit)} para salir de ahí.`);
        why.push(`+ ${minutesLabel(g.fromTerminal)} de viaje hasta el alojamiento.`);
        why.push(`+ ${DROP} min para dejar las valijas: se puede pasear desde las ${fmt(Math.ceil((door + DROP) / 15) * 15)}.`);
      }
      why.push("Estos márgenes son los de este tramo: se ajustan en data/viaje.json.");
      agenda.fixed.push({ id: `${leg.id}:${leaving ? "sale" : "llega"}`, date, who, main: who.some((m) => main.includes(m)), title, mark, items, why });
    }

    for (const s of stays) {
      const who = s.who.filter((m) => voters.includes(m));
      if (s.in.date === date && s.in.time) agenda.marks.push({ date, at: toMin(s.in.time), label: `🔑 check-in desde las ${s.in.time}`, who });
      if (s.out.date === date && s.out.time) agenda.marks.push({ date, at: toMin(s.out.time), label: `🧳 check-out hasta las ${s.out.time}`, who });
    }

    const morning = biggest(stays.filter((s) => s.in.date! < date && date <= s.out.date!));
    const night = biggest(stays.filter((s) => s.in.date! <= date && date < s.out.date!));
    agenda.days[date] = { date, avail, group, start: spot(morning ?? night), home: spot(night ?? morning) };
  }
  return agenda;
}
