import { isMember, trip } from "@/lib/data";
import { countMusts, deleteVote, getCard, getVote, revealedAt, saveVote } from "@/lib/db";
import { body, fail, json } from "@/lib/api";
import type { VoteValue } from "@/lib/types";
import { canVote } from "@/lib/ui";

export const dynamic = "force-dynamic";

const VALUES: VoteValue[] = ["no", "igual", "si", "imperdible"];
const CLOSED = "Esta ciudad ya se reveló: los votos de antes quedaron cerrados.";

// Con la ciudad revelada solo se puede votar lo que falta (o cambiar un voto hecho después del revelado).
function closed(member: string, cardId: string, city: Parameters<typeof revealedAt>[0]) {
  const since = revealedAt(city);
  if (!since) return false;
  const prev = getVote(member, cardId);
  return !!prev && prev.updated_at < since;
}

export async function POST(request: Request) {
  const { member, cardId, value, variant } = await body(request);
  if (!isMember(member)) return fail("¿Quién sos?");
  if (typeof cardId !== "string") return fail("Falta la carta");
  if (!VALUES.includes(value as VoteValue)) return fail("Voto inválido");
  const card = getCard(cardId);
  if (!card) return fail("La carta no existe", 404);
  if (!canVote(trip, member, card.city)) return fail("No votás en esta ciudad.", 403);
  if (closed(member, card.id, card.city)) return fail(CLOSED, 409);

  const vote = value as VoteValue;
  const limit = trip.settings.must_limit_per_city;
  if (vote === "imperdible" && countMusts(member, card.city, card.id) >= limit) {
    return fail(`Ya usaste tus ${limit} imperdibles.`, 409);
  }

  let chosen: string | null = null;
  if ((vote === "si" || vote === "imperdible") && typeof variant === "string") {
    if (!card.variants?.some((v) => v.id === variant)) return fail("Esa variante no existe");
    chosen = variant;
  }

  saveVote(member, card.id, vote, chosen);
  return json({ ok: true, musts: countMusts(member, card.city, "") });
}

export async function DELETE(request: Request) {
  const { member, cardId } = await body(request);
  if (!isMember(member)) return fail("¿Quién sos?");
  if (typeof cardId !== "string") return fail("Falta la carta");
  const card = getCard(cardId);
  if (!card) return fail("La carta no existe", 404);
  if (closed(member, card.id, card.city)) return fail(CLOSED, 409);
  deleteVote(member, card.id);
  return json({ ok: true });
}
