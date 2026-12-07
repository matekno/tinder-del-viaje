import { isCity } from "@/lib/data";
import { getSavedItinerary, isRevealed, saveItinerary } from "@/lib/db";
import { body, fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

// El itinerario que generó alguien del grupo para esa ciudad (lo ven todos). Solo después del revelado.
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  return json({ saved: getSavedItinerary(city) });
}

export async function POST(request: Request) {
  const { city, data } = await body(request);
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  if (!data || typeof data !== "object") return fail("Falta el itinerario");
  const size = JSON.stringify(data).length;
  if (size > 5_000_000) return fail("El itinerario es demasiado grande", 413);
  saveItinerary(city, data);
  return json({ ok: true });
}
