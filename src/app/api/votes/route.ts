import { isMember, trip } from "@/lib/data";
import { countMusts, deleteVote, getCard, isRevealed, saveVote } from "@/lib/db";
import { body, fail, json } from "@/lib/api";
import type { VoteValue } from "@/lib/types";
import { canVote } from "@/lib/ui";

export const dynamic = "force-dynamic";

const VALUES: VoteValue[] = ["no", "igual", "si", "imperdible"];

export async function POST(request: Request) {
  const { member, cardId, value, variant } = await body(request);
  if (!isMember(member)) return fail("¿Quién sos?");
  if (typeof cardId !== "string") return fail("Falta la carta");
  if (!VALUES.includes(value as VoteValue)) return fail("Voto inválido");
  const card = getCard(cardId);
  if (!card) return fail("La carta no existe", 404);
  if (!canVote(trip, member, card.city)) return fail("No votás en esta ciudad.", 403);
  if (isRevealed(card.city)) return fail("Esta ciudad ya se reveló: los votos quedaron cerrados.", 409);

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
  if (isRevealed(card.city)) return fail("Esta ciudad ya se reveló: los votos quedaron cerrados.", 409);
  deleteVote(member, card.id);
  return json({ ok: true });
}
