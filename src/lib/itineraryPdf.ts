"use client";

// PDF del itinerario: de una ciudad (portada + un día por página) o del viaje entero (todas las ciudades reveladas).
import { getJSON } from "./client";
import { renderCover, renderDay, toJpeg, type MapStyle } from "./dayImage";
import { buildAll, fmt, type Itinerary, type SavedItinerary, type Visit } from "./itinerary";
import { annotate, type CardNotes } from "./notes";
import { buildPdf, type PdfPage } from "./pdf";
import type { CityId, Decision, Results, Trip, Weekday } from "./types";
import { CITY_FLAGS, canVote, money } from "./ui";

export const WEEKDAY: Record<Weekday, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};
export const KIND: Record<string, string> = { llegada: "Llegada", completo: "Día completo", salida: "Salida" };

export function dateLabel(date: string, wd: Weekday) {
  const [, m, d] = date.split("-").map(Number);
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${WEEKDAY[wd]} ${d} de ${months[m - 1]}`;
}

export function readMapStyle(): MapStyle {
  try {
    return (localStorage.getItem("viaje:estilo-mapa") as MapStyle) || "oscuro";
  } catch {
    return "oscuro";
  }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function toPage(canvas: HTMLCanvasElement): Promise<PdfPage> {
  const blob = await toJpeg(canvas);
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

// Las páginas de una ciudad: portada con el resumen y una por día con su mapa.
export async function cityPages(trip: Trip, city: CityId, plan: Itinerary, style: MapStyle, onStatus: (s: string) => void): Promise<PdfPage[]> {
  const info = trip.cities.find((c) => c.id === city)!;
  const pages: PdfPage[] = [];
  onStatus(`${info.name}: portada…`);
  const first = plan.days[0]?.day;
  const last = plan.days[plan.days.length - 1]?.day;
  pages.push(
    await toPage(
      renderCover({
        tripName: trip.name,
        cityName: `${CITY_FLAGS[city]} ${info.name}`.trim(),
        person: plan.person,
        range: first && last ? `${dateLabel(first.date, first.weekday)} al ${dateLabel(last.date, last.weekday)}` : "",
        stats: [
          `${plan.coreScheduled} de ${plan.core} ${plan.source === "mesa" ? '"Va"' : "matches"}`,
          ...(plan.extras ? [`+${plan.extras} ${plan.person ? "sin quórum" : "de relleno"}`] : []),
          `~${money(plan.cost, info.currency)} por persona`,
        ],
        days: plan.days.map((d) => ({
          title: dateLabel(d.day.date, d.day.weekday),
          items: [
            ...d.entries.filter((e): e is Visit => e.kind === "visita").map((e) => `${fmt(e.start)} ${e.r.card.name}`),
            ...(d.night ? [`🌙 ${d.night.r.card.name}`] : []),
            ...(d.splits ?? []).map((s) => `${fmt(s.start)} se dividen: ${s.plans.map((p) => `${p.v.r.card.name} (${p.who.join(", ")})`).join(" / ")}`),
          ],
        })),
        leftovers: plan.leftovers.map((l) => ({ name: `${l.r.card.emoji} ${l.r.card.name}`, reason: l.reason })),
        mine: plan.mineLeftovers.map((l) => ({ name: `${l.r.card.emoji} ${l.r.card.name}`, reason: l.reason })),
      }),
    ),
  );
  for (let i = 0; i < plan.days.length; i++) {
    const d = plan.days[i];
    onStatus(`${info.name}: día ${i + 1} de ${plan.days.length}…`);
    pages.push(
      await toPage(
        await renderDay({
          day: d,
          title: dateLabel(d.day.date, d.day.weekday),
          subtitle: `${info.name} · ${KIND[d.day.kind] ?? d.day.kind} · ${fmt(d.start)} a ${fmt(d.end)}`,
          base: { lat: info.base.lat, lng: info.base.lng, label: info.base.address },
          person: plan.person,
          tripName: trip.name,
          style,
        }),
      ),
    );
  }
  return pages;
}

// El itinerario de una ciudad para alguien, con las notas de cada carta (las que valen para todos los planes).
export async function planFor(trip: Trip, city: CityId, member: string | null): Promise<Itinerary | null> {
  const plan = await basePlan(trip, city, member);
  if (!plan) return null;
  const notes = await getJSON<{ notes: CardNotes }>(`/api/notes?city=${city}`).catch(() => ({ notes: {} }));
  return annotate(plan, notes.notes);
}

// El suyo si vota ahí, si no el del grupo. null si todavía no se reveló.
// Si el grupo ya generó uno, se usa ese (el mismo que se ve en la app); si no, se arma en el momento.
async function basePlan(trip: Trip, city: CityId, member: string | null): Promise<Itinerary | null> {
  const info = trip.cities.find((c) => c.id === city)!;
  try {
    const { saved } = await getJSON<{ saved: SavedItinerary | null }>(`/api/itinerary?city=${city}`);
    if (saved) return (member && saved.people[member]) || saved.general;
  } catch {
    return null; // sin revelar
  }
  try {
    const [results, dec] = await Promise.all([
      getJSON<Results>(`/api/results?city=${city}`),
      getJSON<{ decisions: Record<string, Decision> }>(`/api/decisions?city=${city}`),
    ]);
    const { general, people } = buildAll(results, info, dec.decisions, trip.zones[city], info.voters ?? trip.members);
    return member && canVote(trip, member, city) ? people[member] : general;
  } catch {
    return null;
  }
}

// El viaje entero: todas las ciudades reveladas, en el orden del viaje.
export async function tripPdf(trip: Trip, member: string | null, onStatus: (s: string) => void) {
  const style = readMapStyle();
  const pages: PdfPage[] = [];
  const included: string[] = [];
  const missing: string[] = [];
  for (const c of trip.cities) {
    onStatus(`${c.name}: armando…`);
    const plan = await planFor(trip, c.id, member);
    if (!plan) {
      missing.push(c.name);
      continue;
    }
    pages.push(...(await cityPages(trip, c.id, plan, style, onStatus)));
    included.push(c.name);
  }
  if (!pages.length) return { blob: null, included, missing };
  onStatus("Armando el PDF…");
  return { blob: buildPdf(pages), included, missing };
}
