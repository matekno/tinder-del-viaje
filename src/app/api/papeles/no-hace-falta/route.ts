import { body, fail, json } from "@/lib/api";
import { isMember } from "@/lib/data";
import { removePaperSkip, setPaperSkips } from "@/lib/db";
import { WHY_MAX, oneLine, paperOf } from "@/lib/papeles";
import { currentPapers } from "@/lib/papelesServer";

export const dynamic = "force-dynamic";

// "No hace falta": alguien no necesita un papel aunque el viaje diga que sí (por ejemplo, duerme en lo de un familiar).
// Es uno por persona y papel, con el motivo.
export async function PUT(request: Request) {
  const { by, paper, who, why } = await body(request);
  if (!isMember(by)) return fail("¿Quién sos? Elegilo en la pantalla de inicio.");
  const it = currentPapers().items.find((x) => x.key === paper);
  if (!it) return fail("Ese papel ya no está en el viaje.", 404);
  if (!Array.isArray(who) || !who.length || !who.every((m) => typeof m === "string" && it.who.includes(m)))
    return fail("Elegí para quién no hace falta.");
  const reason = oneLine(why, WHY_MAX);
  if (reason.length < 3) return fail("Contá por qué no hace falta, así los demás lo entienden.");
  setPaperSkips(paperOf(it.key), it.who.filter((m) => who.includes(m)), reason, by);
  return json({ ok: true });
}

// Vuelve a hacer falta (por si se marcó de más).
export async function DELETE(request: Request) {
  const { by, paper, member } = await body(request);
  if (!isMember(by)) return fail("¿Quién sos? Elegilo en la pantalla de inicio.");
  if (typeof paper !== "string" || !isMember(member)) return fail("Falta el papel o la persona.");
  if (!removePaperSkip(paperOf(paper), member)) return fail("Eso ya hacía falta.", 404);
  return json({ ok: true });
}
