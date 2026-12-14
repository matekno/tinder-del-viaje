import { isCity, isMember, trip } from "@/lib/data";
import { createDraft, getFinalDraft, isRevealed, listDrafts } from "@/lib/db";
import { cleanBlocks, cleanLog, cleanName } from "@/lib/draft";
import { body, fail, json } from "@/lib/api";
import { cityVoters } from "@/lib/ui";

export const dynamic = "force-dynamic";

const MAX_DRAFTS = 30;

// Los borradores de una ciudad (sin los bloques) y cuál es el definitivo. Solo después del revelado.
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  return json({ drafts: listDrafts(city), final: getFinalDraft(city) });
}

// Un borrador nuevo: a partir de la recomendación o duplicando otro (los bloques los manda el que lo crea).
export async function POST(request: Request) {
  const { city, name, author, blocks, log } = await body(request);
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  const title = cleanName(name);
  if (!title) return fail("Falta el nombre del borrador");
  if (listDrafts(city).length >= MAX_DRAFTS) return fail("Ya hay muchos borradores en esta ciudad: borrá alguno antes de crear otro.");
  const voters = cityVoters(trip, city);
  const days = trip.cities.find((c) => c.id === city)!.days.map((d) => d.date);
  const clean = cleanBlocks(blocks, days, voters);
  if (!clean) return fail("El borrador tiene bloques que no se entienden");
  return json({ draft: createDraft(city, title, isMember(author) ? author : null, clean, cleanLog(log, trip.members)) });
}
