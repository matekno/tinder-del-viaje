import { fail, isAdmin, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!process.env.ADMIN_KEY) return fail("El servidor no tiene ADMIN_KEY configurada.", 500);
  if (!isAdmin(request)) return fail("Clave incorrecta", 401);
  return json({ ok: true });
}
