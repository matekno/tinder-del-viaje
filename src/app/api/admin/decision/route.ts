import { getCard, isRevealed, saveDecision } from "@/lib/db";
import { body, fail, isAdmin, json } from "@/lib/api";
import type { DecisionStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

const STATUSES: DecisionStatus[] = ["va", "quizas", "nofue"];

export async function POST(request: Request) {
  if (!isAdmin(request)) return fail("Clave incorrecta", 401);
  const { cardId, status, variant } = await body(request);
  if (typeof cardId !== "string") return fail("Falta la carta");
  const card = getCard(cardId);
  if (!card) return fail("La carta no existe", 404);
  if (!isRevealed(card.city)) return fail("Primero hay que revelar la ciudad.", 409);
  if (status !== null && !STATUSES.includes(status as DecisionStatus)) return fail("Estado inválido");
  let chosen: string | null = null;
  if (typeof variant === "string") {
    if (!card.variants?.some((v) => v.id === variant)) return fail("Esa variante no existe");
    chosen = variant;
  }
  saveDecision(card.id, status as DecisionStatus | null, chosen);
  return json({ ok: true });
}
