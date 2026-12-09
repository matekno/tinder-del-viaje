import crypto from "node:crypto";

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function fail(message: string, status = 400) {
  return json({ error: message }, status);
}

// Sin ADMIN_KEY configurada no hay clave: cualquiera puede usar los botones de admin.
export function isAdmin(request: Request) {
  const expected = process.env.ADMIN_KEY;
  const given = request.headers.get("x-admin-key") || "";
  if (!expected) return true;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const data = await request.json();
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}
