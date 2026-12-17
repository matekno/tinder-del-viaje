import { isCity, isMember } from "@/lib/data";
import { getCard, getCardNotes, isRevealed, saveCardNote } from "@/lib/db";
import { CARD_NOTE_MAX, cleanNote } from "@/lib/notes";
import { body, fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

// Las notas de las cartas de una ciudad: valen para todos los planes (borradores y recomendación). Como el itinerario, después del revelado.
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  return json({ notes: getCardNotes(city) });
}

// Cambia (o borra, si llega vacía) la nota de una carta. base es lo que decía cuando empezó a escribir:
// si alguien la cambió en el medio no se pisa, y va de vuelta cómo quedó.
export async function PUT(request: Request) {
  const { card, text, base, by } = await body(request);
  const found = typeof card === "string" ? getCard(card) : null;
  if (!found) return fail("Esa carta no existe", 404);
  if (!isRevealed(found.city)) return fail("Todavía no se reveló esta ciudad.", 403);
  if (typeof text !== "string" || typeof base !== "string") return fail("Falta la nota");
  const saved = saveCardNote(found.id, cleanNote(text, CARD_NOTE_MAX), base, isMember(by) ? by : null);
  if (!saved.ok) return json({ error: "Alguien más cambió esta nota mientras escribías.", note: saved.note }, 409);
  return json({ note: saved.note });
}
