import { isCity } from "@/lib/data";
import { setRevealed } from "@/lib/db";
import { body, fail, isAdmin, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isAdmin(request)) return fail("Clave incorrecta", 401);
  const { city, revealed } = await body(request);
  if (!isCity(city)) return fail("Ciudad inválida");
  setRevealed(city, revealed !== false);
  return json({ ok: true });
}
