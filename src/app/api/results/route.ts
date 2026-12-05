import { isCity, trip } from "@/lib/data";
import { getCards, getCityVotes, isRevealed } from "@/lib/db";
import { computeResults } from "@/lib/results";
import { fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  if (!isRevealed(city)) return fail("Todavía no se reveló esta ciudad.", 403);
  const cityInfo = trip.cities.find((c) => c.id === city)!;
  return json(computeResults(trip, cityInfo, getCards(city), getCityVotes(city)));
}
