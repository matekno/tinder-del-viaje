// Cartas agregadas desde la app. Lo usan el formulario (vista previa) y la API (validación).
// Nunca se guarda quién la agregó.
import type { Card, CityId, Duration } from "./types";
import { money } from "./ui";

export const EXTRA_LIMIT_PER_CITY = 40;

export const EXTRA_CATEGORIES: { id: string; label: string; emoji: string }[] = [
  { id: "museo", label: "Museo", emoji: "🏛️" },
  { id: "monumento", label: "Monumento", emoji: "🏰" },
  { id: "paseo", label: "Paseo", emoji: "🚶" },
  { id: "barrio", label: "Barrio", emoji: "🏘️" },
  { id: "mirador", label: "Mirador", emoji: "🌇" },
  { id: "parque", label: "Parque", emoji: "🌳" },
  { id: "mercado", label: "Comida", emoji: "🍽️" },
  { id: "compras", label: "Compras", emoji: "🛍️" },
  { id: "experiencia", label: "Experiencia", emoji: "✨" },
  { id: "noche", label: "Noche", emoji: "🌙" },
  { id: "excursion", label: "Excursión", emoji: "🚆" },
  { id: "otro", label: "Otro", emoji: "📌" },
];

export const EXTRA_DURATIONS: { id: Duration["class"]; label: string; hint: string; minutes: number }[] = [
  { id: "rapida", label: "Rápida", hint: "menos de 1 h", minutes: 45 },
  { id: "corta", label: "1 a 2 h", hint: "un rato", minutes: 90 },
  { id: "media", label: "Medio día", hint: "3 a 4 h", minutes: 240 },
  { id: "dia", label: "Día entero", hint: "excursión", minutes: 480 },
];

export type PriceKind = "gratis" | "monto" | "nose";

export type ExtraInput = {
  name: string;
  description: string;
  category: string;
  zone: string;
  priceKind: PriceKind;
  amount: number | null;
  duration: Duration["class"];
  link: string;
};

function clean(x: unknown, max: number) {
  return typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

// Devuelve los datos limpios o el mensaje de error para mostrar.
export function parseExtra(raw: Record<string, unknown>, zones: Record<string, string>): ExtraInput | string {
  const name = clean(raw.name, 60);
  if (name.length < 2) return "Ponele un nombre.";
  const category = String(raw.category ?? "");
  if (!EXTRA_CATEGORIES.some((c) => c.id === category)) return "Elegí qué tipo de plan es.";
  const description = clean(raw.description, 500);
  if (description.length < 5) return "Escribí una descripción corta.";
  const zone = String(raw.zone ?? "");
  if (!zones[zone]) return "Elegí la zona.";
  const priceKind = raw.priceKind as PriceKind;
  if (priceKind !== "gratis" && priceKind !== "monto" && priceKind !== "nose") return "Elegí el precio.";
  let amount: number | null = priceKind === "gratis" ? 0 : null;
  if (priceKind === "monto") {
    const n = Number(String(raw.amount ?? "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0 || n > 2000) return "Poné un precio válido, o elegí Gratis o No sé.";
    amount = Math.round(n * 100) / 100;
  }
  const duration = raw.duration as Duration["class"];
  if (!EXTRA_DURATIONS.some((d) => d.id === duration)) return "Elegí cuánto dura.";
  let link = clean(raw.link, 300).replace(/\s/g, "");
  if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`;
  if (link) {
    try {
      new URL(link);
    } catch {
      return "El link no parece válido.";
    }
  }
  return { name, description, category, zone, priceKind, amount, duration, link };
}

export function tagline(description: string) {
  const first = description.split(/(?<=[.!?])\s/)[0].replace(/\.$/, "");
  if (first.length <= 90) return first;
  return first.slice(0, 88).replace(/\s+\S*$/, "") + "…";
}

export function sameName(a: string, b: string) {
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  return norm(a) === norm(b);
}

export function priceLabel(input: Pick<ExtraInput, "priceKind" | "amount">, currency: string) {
  if (input.priceKind === "gratis") return "Gratis";
  if (input.priceKind === "nose" || input.amount === null) return "Precio a averiguar";
  return money(input.amount, currency);
}

export function cardFromExtra(id: string, city: CityId, currency: string, input: ExtraInput, at: [number, number]): Card {
  const category = EXTRA_CATEGORIES.find((c) => c.id === input.category) ?? EXTRA_CATEGORIES[0];
  const duration = EXTRA_DURATIONS.find((d) => d.id === input.duration) ?? EXTRA_DURATIONS[1];
  return {
    id,
    city,
    name: input.name,
    emoji: category.emoji,
    tagline: tagline(input.description),
    description: input.description,
    category: category.id,
    zone: input.zone,
    lat: at[0],
    lng: at[1],
    stops: [],
    price: { amount: input.priceKind === "nose" ? null : input.amount, currency, label: priceLabel(input, currency) },
    duration: { minutes: duration.minutes, class: duration.id },
    outdoor: false,
    time_pref: "cualquiera",
    hours: null,
    closed_days: [],
    only_days: [],
    preferred_days: [],
    slots: [],
    booking: null,
    flexible_location: false,
    travel_note: null,
    warnings: [],
    tags: input.priceKind === "gratis" ? ["gratis"] : [],
    link: input.link || null,
    image: { wiki: null, url: null, gallery: [] },
    checked: false,
    custom: true,
  };
}
