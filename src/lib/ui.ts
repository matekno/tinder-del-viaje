import type { Card, Category, CityId, Duration, Hours, Trip, VoteValue, Weekday } from "./types";

export const CITY_NAMES: Record<CityId, string> = { londres: "Londres", liverpool: "Liverpool", paris: "París", berlin: "Berlín", praga: "Praga", budapest: "Budapest" };
export const CITY_FLAGS: Record<CityId, string> = { londres: "🇬🇧", liverpool: "🇬🇧", paris: "🇫🇷", berlin: "🇩🇪", praga: "🇨🇿", budapest: "🇭🇺" };

// Quiénes votan en una ciudad (por defecto, todos).
export function cityVoters(trip: Trip, city: CityId): string[] {
  const c = trip.cities.find((x) => x.id === city);
  return c?.voters ?? trip.members;
}

export function canVote(trip: Trip, member: string, city: CityId) {
  return cityVoters(trip, city).includes(member);
}

// La ciudad siguiente en el orden del viaje (para los botones "Ir a ...").
export function nextCity(trip: Trip, city: CityId, member?: string | null): CityId {
  const ids = trip.cities.map((c) => c.id).filter((id) => !member || canVote(trip, member, id) || id === city);
  const i = ids.indexOf(city);
  return ids[(i + 1) % ids.length] ?? city;
}

const PALETTE = ["#F97316", "#EC4899", "#22C55E", "#3B82F6", "#EAB308", "#A855F7", "#14B8A6"];

export function memberColor(name: string, members: string[]) {
  const i = members.indexOf(name);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}

// Las fotos de cada uno están en public/fotos (cuadradas, 256 px). Quien no tenga foto se muestra con su inicial.
const MEMBER_PHOTOS = new Set(["Rapo", "Romi", "Pere", "Ari", "Colton", "Mati", "Uri"]);

export function memberPhoto(name: string): string | null {
  return MEMBER_PHOTOS.has(name) ? `/fotos/${name.toLowerCase()}.webp` : null;
}

export const VOTES: Record<VoteValue, { label: string; short: string; emoji: string; color: string }> = {
  no: { label: "No me interesa", short: "No", emoji: "✕", color: "#F43F5E" },
  igual: { label: "Me da igual", short: "Igual", emoji: "😐", color: "#94A3B8" },
  si: { label: "Sí", short: "Sí", emoji: "♥", color: "#22C55E" },
  imperdible: { label: "Imperdible", short: "Imperdible", emoji: "⭐", color: "#FACC15" },
};

export const CATEGORY: Record<Category, { label: string; color: string }> = {
  total: { label: "Match total", color: "#FACC15" },
  match: { label: "Match", color: "#22C55E" },
  subgrupo: { label: "Subgrupo", color: "#F59E0B" },
  capricho: { label: "Capricho", color: "#A855F7" },
  descartada: { label: "Cementerio", color: "#64748B" },
};

export const DURATION_LABEL: Record<Duration["class"], string> = {
  rapida: "Rápida",
  corta: "1 a 2 h",
  media: "Medio día",
  dia: "Día entero",
};

const DAY_PLURAL: Record<Weekday, string> = {
  mon: "lunes",
  tue: "martes",
  wed: "miércoles",
  thu: "jueves",
  fri: "viernes",
  sat: "sábados",
  sun: "domingos",
};
const DAY_ORDER: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function joinEs(items: string[]) {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + " y " + items[items.length - 1];
}

export function daysEs(days: Weekday[]) {
  return joinEs([...days].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b)).map((d) => DAY_PLURAL[d]));
}

export function hoursLines(hours: Hours | null): string[] {
  if (!hours) return [];
  const lines = [`En general de ${hours.default[0]} a ${hours.default[1]}`];
  for (const d of DAY_ORDER) {
    const h = hours[d];
    if (h) lines.push(`Los ${DAY_PLURAL[d]} de ${h[0]} a ${h[1]}`);
  }
  return lines;
}

export function minutesLabel(m: number) {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r}` : `${h} h`;
}

// Coronas y forintes van después del número (450 Kč, 9.000 Ft); libras y euros, antes.
const SUFFIX: Record<string, string> = { CZK: " Kč", HUF: " Ft" };

export function money(amount: number, currency: string) {
  const n = Math.round(amount * 100) / 100;
  const decimals = Number.isInteger(n) ? 0 : 2;
  const num = n.toLocaleString("es-AR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (SUFFIX[currency]) return num + SUFFIX[currency];
  const symbol = currency === "GBP" ? "£" : currency === "EUR" ? "€" : currency + " ";
  return symbol + num;
}

export function zoneName(zones: Record<CityId, Record<string, string>>, card: Card) {
  return zones[card.city]?.[card.zone] ?? card.zone;
}

export function badges(card: Card): string[] {
  const out: string[] = [];
  if (card.tags.includes("gratis")) out.push("Gratis");
  if (card.booking?.required) out.push("Hay que reservar");
  if (card.closed_days.length) out.push(`Cierra los ${daysEs(card.closed_days)}`);
  if (card.only_days.length) out.push(`Solo los ${daysEs(card.only_days)}`);
  if (card.time_pref === "noche") out.push("Mejor de noche");
  return out;
}

const GRADIENTS: Record<string, [string, string]> = {
  monumento: ["#7C3AED", "#DB2777"],
  museo: ["#2563EB", "#7C3AED"],
  mirador: ["#0EA5E9", "#22D3EE"],
  paseo: ["#16A34A", "#84CC16"],
  barrio: ["#EA580C", "#F59E0B"],
  parque: ["#15803D", "#4ADE80"],
  mercado: ["#B45309", "#F97316"],
  compras: ["#DB2777", "#F472B6"],
  foto: ["#4F46E5", "#06B6D4"],
  experiencia: ["#9333EA", "#F43F5E"],
  noche: ["#1E1B4B", "#7C3AED"],
  excursion: ["#0F766E", "#65A30D"],
};

export function gradient(category: string) {
  const [a, b] = GRADIENTS[category] ?? ["#475569", "#94A3B8"];
  return `linear-gradient(135deg, ${a}, ${b})`;
}

// Mezcla estable: la misma persona ve siempre el mismo orden en la misma ciudad.
function seedFrom(text: string) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function shuffled<T extends { id: string }>(items: T[], seed: string): T[] {
  const rand = seedFrom(seed);
  const out = [...items].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}
