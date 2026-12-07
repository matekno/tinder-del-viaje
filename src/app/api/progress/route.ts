import { CITY_IDS } from "@/lib/data";
import { getProgress, isRevealed } from "@/lib/db";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ ...getProgress(), revealed: Object.fromEntries(CITY_IDS.map((c) => [c, isRevealed(c)])) });
}
