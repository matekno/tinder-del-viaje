import { CITY_IDS } from "@/lib/data";
import { getFinalDraft, getProgress, isRevealed } from "@/lib/db";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  const revealed = Object.fromEntries(CITY_IDS.map((c) => [c, isRevealed(c)]));
  // final: si esa ciudad ya tiene un itinerario definitivo (solo se sabe después del revelado).
  return json({ ...getProgress(), revealed, final: Object.fromEntries(CITY_IDS.map((c) => [c, revealed[c] && !!getFinalDraft(c)])) });
}
