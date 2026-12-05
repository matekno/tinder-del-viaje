import { isCity } from "@/lib/data";
import { resetVotes } from "@/lib/db";
import { body, fail, isAdmin, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isAdmin(request)) return fail("Clave incorrecta", 401);
  const { city } = await body(request);
  if (city !== undefined && !isCity(city)) return fail("Ciudad inválida");
  resetVotes(city);
  return json({ ok: true });
}
