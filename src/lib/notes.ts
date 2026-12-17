// Las notas del itinerario. Hay dos:
// - la de un bloque, que vive adentro de ese borrador (Block.note) y se guarda, se deshace y se registra con él;
// - la de una carta (un tour, un museo, una experiencia), que vale para todos los planes donde aparezca:
//   cualquier borrador, la recomendación, la imagen del día y el PDF. Vive aparte, en la base.
import type { Itinerary, ItineraryDay, Visit } from "./itinerary";

export const BLOCK_NOTE_MAX = 500;
export const CARD_NOTE_MAX = 1000;

export type CardNote = { text: string; by: string | null; at: string };
export type CardNotes = Record<string, CardNote>; // por id de carta

// Cómo llega a la imagen del día y al PDF: "plan" es la del borrador, "lugar" la de la carta.
export type PlanNote = { text: string; scope: "plan" | "lugar" };
export const NOTE_ICON: Record<PlanNote["scope"], string> = { plan: "📝", lugar: "📌" };

// Sin espacios de más en las puntas ni renglones vacíos de a muchos. "" si no queda nada.
export function cleanNote(x: unknown, max: number): string {
  if (typeof x !== "string") return "";
  return x
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
}

// La recomendación no tiene bloques: le llegan solo las notas de cada carta.
export function annotate(plan: Itinerary, notes: CardNotes): Itinerary {
  if (!Object.keys(notes).length) return plan;
  const visit = (v: Visit): Visit => {
    const n = notes[v.r.card.id];
    return n ? { ...v, notes: [{ text: n.text, scope: "lugar" }] } : v;
  };
  const day = (d: ItineraryDay): ItineraryDay => ({
    ...d,
    entries: d.entries.map((e) => (e.kind === "visita" ? visit(e) : e)),
    night: d.night ? visit(d.night) : null,
    ...(d.splits ? { splits: d.splits.map((s) => ({ ...s, plans: s.plans.map((p) => ({ ...p, v: visit(p.v) })) })) } : {}),
  });
  return { ...plan, days: plan.days.map(day) };
}
