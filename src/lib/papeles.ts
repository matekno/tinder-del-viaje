// Los papeles del viaje: qué necesita cada uno y dónde está cada cosa en Drive. Los archivos viven en Drive, nunca en la app.
// - Lo que hace falta sale del viaje (data/viaje.json: cada tramo y cada alojamiento), de los documentos que pide cada
//   país y de las entradas del itinerario definitivo de cada ciudad (tickets.ts).
// - Lo que ya está subido es la suma de dos cosas: data/papeles.json, el mapa de la carpeta de Drive (se regenera a mano
//   leyendo la carpeta), y los links que cada uno pega desde la app, que se guardan en la base y aparecen al instante.
//   El repo es público: en el mapa no van códigos de reserva ni nombres reales, solo el id de Drive.
// - Lo que alguien no necesita ("no hace falta") se marca desde la app y también queda en la base.
// - Lo que el viaje no pide (la reserva de un restaurante, una entrada suelta, otro documento) se agrega desde la app
//   como "otra cosa": tiene nombre propio, no cuenta como que falta y también queda en la base.
// Un papel es uno solo para todos los que lo necesitan (la reserva del Airbnb, el pasaporte de cada uno): cada archivo
// dice a quiénes cubre, así una reserva del grupo vale para todos y un pasaje individual solo para su dueño.
import type { Journey, Leg } from "./journey";

// id: el id de Drive en los del mapa; en los que se pegaron desde la app, el de esa marca ("app-…"), que se puede borrar.
export type PaperFile = {
  id: string;
  url: string;
  label: string;
  folder: string;
  who: string[];
  for: string[];
  added?: { by: string | null; at: string }; // solo en los que se pegaron desde la app
};

// Algo que alguien no necesita aunque el viaje diga que sí (por ejemplo, dormir en lo de un familiar, sin reserva).
export type NotNeeded = { for: string; who: string[]; why: string };

// data/papeles.json: la carpeta de Drive leída con el conector.
export type DriveMap = {
  updated: string;
  root: string; // la carpeta "EUROBARADERO · Nueva organización"
  folders: Record<string, string>; // "03 Londres", "00 Personal/Rapo"… -> url
  files: PaperFile[];
};

// Lo que marcó el grupo desde la app (la base).
export type Marks = { files: PaperFile[]; skips: NotNeeded[] };

// Lo que se ve: el mapa de Drive más lo marcado desde la app.
export type Papeles = DriveMap & { notNeeded: NotNeeded[] };

// Si el mapa ya tiene un archivo que alguien pegó desde la app (porque se volvió a leer la carpeta), queda el del mapa.
export function withMarks(map: DriveMap, marks: Marks): Papeles {
  const inMap = (f: PaperFile) =>
    map.files.some((g) => g.url === f.url && (!!extraOf(f) || f.for.every((k) => g.for.includes(k))) && f.who.every((m) => g.who.includes(m)));
  return { ...map, files: [...map.files, ...marks.files.filter((f) => !inMap(f))], notNeeded: marks.skips };
}

// Una entrada o un turno del itinerario definitivo (lo arma tickets.ts en el servidor).
export type Ticket = {
  key: string;
  place: string;
  title: string;
  icon: string;
  date: string;
  time: string;
  variant: string | null;
  who: string[];
  hint: string | null;
  link: string | null;
};

// Una parada del itinerario definitivo que hoy no pide comprobante: se puede marcar que sí lo lleva. off: la carta
// pedía reservar y alguien marcó que no hace falta (se puede volver a pedir).
export type TicketOption = { card: string; place: string; title: string; icon: string; date: string; time: string; who: string[]; off: boolean };

// La carta de una entrada, a partir de su clave ("ticket:<carta>" o "ticket:<carta>@<día y hora>").
export const ticketCard = (key: string) => (key.startsWith("ticket:") ? paperOf(key).slice("ticket:".length) : null);

// Si se va a lo mismo en días distintos hay una entrada por vez, y la clave dice cuál. Lo que se marca se guarda con la de
// la carta, sin la vez: así no se pierde si cambia la hora, o si se agrega o se saca un día. Cada vez muestra lo de los que van.
export const ticketKey = (card: string, when?: string) => `ticket:${card}${when ? `@${when}` : ""}`;
export const paperOf = (key: string) => (key.startsWith("ticket:") ? key.split("@")[0] : key);

export type Kind = "doc" | "leg" | "stay" | "ticket";

export type Item = {
  key: string; // "doc:pasaporte", "leg:<id>", "stay:<id>", "ticket:<carta>" (con "@<día y hora>" si se va más de una vez)
  kind: Kind;
  icon: string;
  title: string;
  short: string; // para la tabla de documentos
  detail: string;
  when: string; // "AAAA-MM-DD HH:MM", para ordenar (vacío en documentos)
  end: string | null; // el último día en que sirve: después ya pasó
  due: string | null; // hasta cuándo hay que tenerlo (los permisos de entrada)
  place: string | null; // de qué lugar es: define la carpeta. Los documentos van en la carpeta de cada uno.
  unverified: boolean; // el tramo o la estadía todavía no tiene comprobante en el viaje
  who: string[]; // quiénes lo necesitan, en el orden del grupo
  skipped: Record<string, string>; // quiénes no lo necesitan y por qué
  files: PaperFile[]; // todos los archivos que lo cubren, de quien sea
  buy: string | null; // dónde se saca (entradas)
  hint: string | null;
};

export type Category = { id: "doc" | "viaje" | "ticket"; label: string };
export const CATEGORIES: Category[] = [
  { id: "doc", label: "Documentos" },
  { id: "viaje", label: "Pasajes y alojamientos" },
  { id: "ticket", label: "Entradas" },
];
const categoryOf = (k: Kind): Category["id"] => (k === "doc" ? "doc" : k === "ticket" ? "ticket" : "viaje");

// Etiquetas para el link que se pega: cortas, para que se entienda qué es sin abrirlo. Si no se elige, va la primera.
const LABELS: Record<string, string[]> = {
  "doc:pasaporte": ["Foto", "Pasaporte"],
  "doc:dni": ["Frente", "Dorso", "Frente y dorso"],
  "doc:eta-israel": ["ETA aprobada", "Captura"],
  "doc:eta-uk": ["ETA aprobada", "Captura"],
  "doc:seguro": ["Póliza", "Captura"],
  leg: ["Pasaje", "Pase de abordar", "Reserva", "Factura", "Captura"],
  stay: ["Reserva", "Confirmación", "Factura", "Captura"],
  ticket: ["Entrada", "Reserva", "Captura"],
  doc: ["Foto", "Captura"],
};
export const labelsFor = (it: Item) => LABELS[it.key] ?? LABELS[it.kind];

export const LABEL_MAX = 40;
export const WHY_MAX = 120;
// Un texto corto, en una línea (la etiqueta de un link, por qué algo no hace falta).
export const oneLine = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

// Cada lugar tiene su carpeta. Un pasaje va en la carpeta del lugar al que lleva; la vuelta a casa, en "10 Vuelta".
export const PLACE_FOLDER: Record<string, string> = {
  Israel: "01 Israel",
  Madrid: "02 Madrid",
  Londres: "03 Londres",
  Berlín: "04 Berlín",
  Edimburgo: "05 Edimburgo",
  Liverpool: "06 Liverpool",
  París: "07 París",
  Praga: "08 Praga",
  Budapest: "09 Budapest",
  "Buenos Aires": "10 Vuelta",
};

const HOME = "Buenos Aires";
export const placeName = (place: string) => (place === HOME ? "La vuelta" : place);
const UK = ["Londres", "Liverpool", "Edimburgo"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const shortDate = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
const MODE_ICON = { avion: "✈️", bus: "🚌", tren: "🚆" };

// ---------- todo lo que hace falta, para todo el grupo ----------

export function tripItems(journey: Journey, papeles: Papeles, tickets: Ticket[]): Item[] {
  const members = journey.members;
  const order = (names: string[]) => members.filter((m) => names.includes(m));
  const base = (key: string, kind: Kind, who: string[]): Item => {
    const skipped: Record<string, string> = {};
    const paper = paperOf(key);
    for (const n of papeles.notNeeded) if (n.for === paper) for (const m of n.who) skipped[m] = n.why;
    return {
      key,
      kind,
      icon: "",
      title: "",
      short: "",
      detail: "",
      when: "",
      end: null,
      due: null,
      place: null,
      unverified: false,
      who: order(who),
      skipped,
      files: papeles.files.filter((f) => f.for.includes(paper) && (key === paper || f.who.some((m) => who.includes(m)))),
      buy: null,
      hint: null,
    };
  };

  // Permisos de entrada: los necesita quien tenga un tramo que llega ahí, antes del primero de esos tramos.
  const entry = (places: string[]) => {
    const legs = journey.legs.filter((l) => places.includes(l.to) && l.depart.date);
    return { who: [...new Set(legs.flatMap((l) => l.who))], due: legs.map((l) => l.depart.date!).sort()[0] ?? null };
  };
  const israel = entry(["Israel"]);
  const uk = entry(UK);
  const docs: Item[] = [
    { ...base("doc:pasaporte", "doc", members), icon: "🛂", title: "Pasaporte", short: "Pasaporte", detail: "La hoja de la foto. Tiene que vencer después del 31/7/2027." },
    { ...base("doc:dni", "doc", members), icon: "🪪", title: "DNI", short: "DNI", detail: "Frente y dorso." },
    {
      ...base("doc:eta-israel", "doc", israel.who),
      icon: "🎫",
      title: "ETA de Israel",
      short: "ETA Israel",
      detail: "Se saca en israel-entry.piba.gov.il, cada uno la suya. Tarda de 24 a 72 horas.",
      due: israel.due,
    },
    {
      ...base("doc:eta-uk", "doc", uk.who),
      icon: "🎫",
      title: "ETA del Reino Unido",
      short: "ETA UK",
      detail: "Se saca en gov.uk/eta/apply o en la app UK ETA. Puede tardar 3 días hábiles.",
      due: uk.due,
    },
    {
      ...base("doc:seguro", "doc", members),
      icon: "🩹",
      title: "Seguro de viaje",
      short: "Seguro",
      detail: "Póliza y teléfono de asistencia. Que cubra Israel, Reino Unido y Schengen.",
    },
  ].filter((d) => d.who.length);

  const legs: Item[] = journey.legs.map((l) => {
    const date = l.depart.date ?? l.arrive.date;
    return {
      ...base(`leg:${l.id}`, "leg", l.who),
      icon: l.mode ? MODE_ICON[l.mode] : "🧭",
      title: `${l.from} → ${l.to}`,
      detail: [date && shortDate(date), l.depart.time, l.carrier].filter(Boolean).join(" · ") || "Todavía sin fecha ni medio",
      when: `${date ?? "9999"} ${l.depart.time ?? "00:00"}`,
      end: l.arrive.date ?? date,
      place: destination(journey, l),
      unverified: l.source === "cronograma",
    };
  });

  const stays: Item[] = journey.stays.map((s) => ({
    ...base(`stay:${s.id}`, "stay", s.who),
    icon: "🛏️",
    title: `Dormir en ${s.place}`,
    detail: [s.in.date && s.out.date && `${shortDate(s.in.date)} al ${shortDate(s.out.date)}`, s.lodging?.name ?? (s.with ? `con ${s.with}` : "Todavía sin el lugar")]
      .filter(Boolean)
      .join(" · "),
    when: `${s.in.date ?? "9999"} ${s.in.time ?? "23:59"}`,
    end: s.out.date,
    place: s.place,
    unverified: s.source === "cronograma",
    hint: s.who.length > 1 ? "Con una reserva alcanza para todos los que duermen ahí." : null,
  }));

  const entries: Item[] = tickets.map((t) => ({
    ...base(t.key, "ticket", t.who),
    icon: t.icon,
    title: t.title,
    detail: [shortDate(t.date), t.time, t.variant].filter(Boolean).join(" · "),
    when: `${t.date} ${t.time}`,
    end: t.date,
    place: t.place,
    buy: t.link,
    hint: t.hint,
  }));

  return [...docs, ...[...legs, ...stays, ...entries].sort((a, b) => a.when.localeCompare(b.when))];
}

// El lugar al que lleva un tramo. Si sigue viaje el mismo día (Ezeiza → Madrid → Tel Aviv), es el del final:
// es el pasaje para llegar ahí.
function destination(journey: Journey, leg: Leg) {
  let at = leg;
  for (let i = 0; i < 3; i++) {
    const next = journey.legs.find(
      (l) => l !== at && l.from === at.to && l.depart.date && l.depart.date === at.arrive.date && at.who.every((m) => l.who.includes(m)),
    );
    if (!next) break;
    at = next;
  }
  return at.to;
}

// ---------- quién lo tiene ----------

export const needs = (it: Item, m: string) => it.who.includes(m) && !it.skipped[m];
export const has = (it: Item, m: string) => it.files.some((f) => f.who.includes(m));
export const missing = (it: Item) => it.who.filter((m) => !it.skipped[m] && !has(it, m));
export const filesOf = (it: Item, m: string) => it.files.filter((f) => f.who.includes(m));

export function folderOf(papeles: Papeles, it: Item, m: string | null): { name: string; url: string } {
  const name = it.kind === "doc" ? (m ? `00 Personal/${m}` : "00 Personal") : it.place ? (PLACE_FOLDER[it.place] ?? "") : "";
  return { name, url: papeles.folders[name] ?? papeles.root };
}

// ---------- otras cosas, que el viaje no pide ----------

// Se guardan como los demás links, con "otro:<tipo>" en vez de un papel del viaje y el nombre como etiqueta.
export type ExtraKind = "reserva" | "entrada" | "pasaje" | "documento" | "otra";
export const EXTRAS: { id: ExtraKind; icon: string; label: string; example: string }[] = [
  { id: "reserva", icon: "🧾", label: "Reserva", example: "Cena del 20 en París" },
  { id: "entrada", icon: "🎟️", label: "Entrada", example: "Partido del sábado" },
  { id: "pasaje", icon: "🚆", label: "Pasaje", example: "Tren al aeropuerto" },
  { id: "documento", icon: "📄", label: "Documento", example: "Carnet de vacunas" },
  { id: "otra", icon: "📎", label: "Otra cosa", example: "Mapa del subte" },
];
export const TITLE_MAX = 60;
export const extraKey = (kind: ExtraKind) => `otro:${kind}`;
export const extraOf = (f: PaperFile) => EXTRAS.find((x) => f.for.includes(extraKey(x.id))) ?? null;

// Dónde se sube: la carpeta del lugar; sin lugar, la personal si es de uno solo, o la del viaje si es de varios.
export function extraFolder(papeles: Papeles, place: string | null, who: string[]): { name: string; url: string } {
  const name = place ? (PLACE_FOLDER[place] ?? "") : who.length === 1 ? `00 Personal/${who[0]}` : "";
  return { name, url: papeles.folders[name] ?? papeles.root };
}

// De qué lugar es, por la carpeta. null si no es de ninguno en particular.
export function extraPlace(f: PaperFile) {
  const place = Object.keys(PLACE_FOLDER).find((p) => PLACE_FOLDER[p] === f.folder);
  return place ? placeName(place) : null;
}

// Primero lo que no es de un lugar y después en el orden de las carpetas, que es el del viaje.
const sortExtras = (files: PaperFile[]) => {
  const rank = (f: PaperFile) => (extraPlace(f) ? f.folder : "");
  return files.filter(extraOf).sort((a, b) => rank(a).localeCompare(rank(b)) || a.label.localeCompare(b.label));
};

export type Stat = Category & { have: number; total: number };

function stats(items: Item[], count: (it: Item) => [number, number]): Stat[] {
  return CATEGORIES.map((c) => {
    const mine = items.filter((it) => categoryOf(it.kind) === c.id);
    const [have, total] = mine.map(count).reduce(([h, t], [a, b]) => [h + a, t + b], [0, 0]);
    return { ...c, have, total };
  }).filter((s) => s.total > 0);
}

// ---------- lo de una persona ----------

// Un tramo del viaje en un mismo lugar: lo que va en la misma carpeta, en orden. Un lugar puede volver más tarde
// (Madrid al principio y al final), y entonces es otra etapa.
export type Stage = { place: string; folder: string; from: string; to: string; items: Item[] };

export function personPlan(items: Item[], papeles: Papeles, m: string) {
  const mine = items.filter((it) => it.who.includes(m));
  const docs = mine.filter((it) => it.kind === "doc");
  const stages: Stage[] = [];
  for (const it of mine.filter((x) => x.kind !== "doc")) {
    const place = it.place ?? "";
    const folder = PLACE_FOLDER[place] ?? "";
    const last = stages[stages.length - 1];
    const day = it.when.slice(0, 10);
    const end = it.end ?? day;
    if (last && last.folder === folder) {
      last.items.push(it);
      if (end > last.to) last.to = end;
    } else stages.push({ place: placeName(place), folder, from: day, to: end, items: [it] });
  }
  const used = new Set(mine.flatMap((it) => it.files.map((f) => f.id)));
  const rest = papeles.files.filter((f) => f.who.includes(m) && !used.has(f.id));
  const counted = mine.filter((it) => needs(it, m));
  return { docs, stages, others: rest.filter((f) => !extraOf(f)), extras: sortExtras(rest), stats: stats(counted, (it) => [has(it, m) ? 1 : 0, 1]) };
}

// ---------- lo de todos ----------

export type Section = { folder: string; url: string; items: Item[] };

export function groupPlan(items: Item[], papeles: Papeles) {
  const docs = items.filter((it) => it.kind === "doc");
  const byFolder = new Map<string, Item[]>();
  for (const it of items.filter((x) => x.kind !== "doc")) {
    const folder = PLACE_FOLDER[it.place ?? ""] ?? "";
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), it]);
  }
  const sections: Section[] = [...byFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, list]) => ({ folder, url: papeles.folders[folder] ?? papeles.root, items: list }));
  // Documentos: cada persona cuenta (cada uno sube el suyo). Lo demás: el papel cuenta una vez, completo o no.
  const count = (it: Item): [number, number] => {
    const need = it.who.filter((m) => !it.skipped[m]);
    if (it.kind === "doc") return [need.length - missing(it).length, need.length];
    return need.length ? [missing(it).length ? 0 : 1, 1] : [0, 0];
  };
  return { docs, sections, extras: sortExtras(papeles.files), stats: stats(items, count) };
}

// Un grupo de personas dicho corto: "los 7", "todos menos Pere" o los nombres.
export function people(list: string[], members: string[], join: (names: string[]) => string) {
  if (list.length === members.length) return `los ${members.length}`;
  if (list.length === members.length - 1 && members.length > 3) return `todos menos ${members.find((m) => !list.includes(m))}`;
  return join(list);
}

// Lo que falta, para mandar al grupo de WhatsApp.
export function missingText(items: Item[], members: string[], today: string, link: string) {
  const names = (list: string[]) => people(list, members, (l) => l.join(", "));
  const lines = [`📁 *Papeles que faltan en Drive* (al ${shortDate(today)})`];
  for (const c of CATEGORIES) {
    const open = items.filter((it) => categoryOf(it.kind) === c.id && missing(it).length && (it.end ?? "9999") >= today);
    if (!open.length) continue;
    lines.push("", `*${c.label}*`);
    for (const it of open) {
      const when = it.kind === "doc" ? (it.due ? ` (antes del ${shortDate(it.due)})` : "") : it.when.startsWith("9999") ? "" : ` (${shortDate(it.when.slice(0, 10))})`;
      lines.push(`• ${it.title}${when}: ${names(missing(it))}`);
    }
  }
  lines.push("", `Cada uno ve lo suyo y dónde subirlo acá: ${link}`);
  return lines.join("\n");
}
