import { isCity } from "@/lib/data";
import { getCards, isRevealed, publicCard } from "@/lib/db";
import { fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  const revealed = isRevealed(city);
  return json({ revealed, cards: getCards(city).map((c) => publicCard(c, revealed)) });
}
