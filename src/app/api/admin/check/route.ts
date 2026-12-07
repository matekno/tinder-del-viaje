import { fail, isAdmin, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isAdmin(request)) return fail("Clave incorrecta", 401);
  return json({ ok: true, open: !process.env.ADMIN_KEY });
}
