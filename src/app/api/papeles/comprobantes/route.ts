import { body, fail, json } from "@/lib/api";
import { isMember } from "@/lib/data";
import { setTicketChoice } from "@/lib/db";
import { ticketCard } from "@/lib/papeles";
import { currentPapers } from "@/lib/papelesServer";

export const dynamic = "force-dynamic";

// Si una parada del itinerario definitivo lleva comprobante (una entrada, un turno, un registro), aunque la carta no lo
// pida, o si no lo lleva aunque la carta diga que hay que reservar. needs: true sí, false no, null volver a lo de la carta.
export async function PUT(request: Request) {
  const { by, card, needs } = await body(request);
  if (!isMember(by)) return fail("¿Quién sos? Elegilo en la pantalla de inicio.");
  if (needs !== true && needs !== false && needs !== null) return fail("Falta decir si lleva comprobante.");
  const { items, options } = currentPapers();
  const known = options.some((o) => o.card === card) || items.some((it) => ticketCard(it.key) === card);
  if (typeof card !== "string" || !known) return fail("Esa parada no está en ningún itinerario definitivo.", 404);
  setTicketChoice(card, needs);
  return json({ ok: true });
}
