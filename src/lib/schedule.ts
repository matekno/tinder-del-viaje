// Los días de cada ciudad salen del viaje real (data/viaje.json): desde qué hora se puede pasear el día que llegan,
// hasta qué hora el día que se van, y quiénes están cada día. Así el itinerario no depende de horarios cargados a mano.
import { VEHICLE, nextDate, type Journey, type Leg, type Stay } from "./journey";
import type { City, CityDay, Weekday } from "./types";
import { joinEs } from "./ui";

const DAY_START = 9 * 60;
const DAY_END = 19 * 60;
const MIN_WINDOW = 120; // con menos de dos horas no se cuenta como día de paseo
// De que llegan a que pueden salir a pasear (migraciones, llegar a la ciudad, dejar las valijas).
const AFTER = { avion: 150, bus: 60, tren: 60 };
// Antes de irse: buscar las valijas y llegar con margen.
const BEFORE = { avion: 210, bus: 120, tren: 120 };
const NIGHT_DEPARTURE = 23 * 60; // si salen después de las 23 todavía hay plan de noche
const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
const fmt = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

type Win = {
  from: number;
  to: number;
  limit: number | null; // a esa hora tienen que estar listos para irse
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

  let from = DAY_START;
  if (arrive?.arrive.time) from = Math.ceil((toMin(arrive.arrive.time) + AFTER[arrive.mode ?? "bus"]) / 30) * 30;
  // Sin hora de llegada, lo seguro es el check-in.
  else if (arrive || !sleptHere) from = toMin(entering?.in.time ?? "12:00");
  from = Math.max(DAY_START, from);

  let limit: number | null = null;
  if (leave?.depart.time) limit = Math.floor((toMin(leave.depart.time) - BEFORE[leave.mode ?? "bus"]) / 30) * 30;
  // Sin hora de salida no se puede contar con esa persona ese día.
  else if (leave) limit = DAY_START;
  const to = Math.max(from, Math.min(DAY_END, limit ?? DAY_END));

  const night = sleepsHere || (!!leave?.depart.time && toMin(leave.depart.time) >= NIGHT_DEPARTURE);
  return { from, to, limit, night, arrive, leave, entering, leaving };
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
