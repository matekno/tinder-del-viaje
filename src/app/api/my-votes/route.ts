import { isCity, isMember } from "@/lib/data";
import { getMyVotes } from "@/lib/db";
import { fail, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const member = params.get("member");
  const city = params.get("city");
  if (!isMember(member)) return fail("¿Quién sos?");
  if (!isCity(city)) return fail("Ciudad inválida");
  return json({ votes: getMyVotes(member, city) });
}
