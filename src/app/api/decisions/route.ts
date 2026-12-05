import { isCity } from "@/lib/data";
import { getDecisions, isRevealed } from "@/lib/db";
import { fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  return json({ decisions: getDecisions(city) });
}
