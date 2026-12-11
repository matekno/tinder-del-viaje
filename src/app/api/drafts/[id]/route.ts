import { isMember, trip } from "@/lib/data";
import { getDraft, getFinalDraft, isRevealed, removeDraft, renameDraft, saveDraft, setFinalDraft } from "@/lib/db";
import { cleanBlocks, cleanLog, cleanName } from "@/lib/draft";
import { body, fail, json } from "@/lib/api";
import { cityVoters } from "@/lib/ui";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/drafts/[id]">;

async function find(ctx: Ctx) {
  const { id } = await ctx.params;
  const draft = getDraft(id);
  return draft && isRevealed(draft.city) ? draft : null;
}

export async function GET(_request: Request, ctx: Ctx) {
  const draft = await find(ctx);
  if (!draft) return fail("Ese borrador no existe", 404);
  return json({ draft, final: getFinalDraft(draft.city) === draft.id });
}

// Guarda los bloques (con el rev que tenía quien edita), cambia el nombre o lo marca como definitivo.
export async function PUT(request: Request, ctx: Ctx) {
  const draft = await find(ctx);
  if (!draft) return fail("Ese borrador no existe", 404);
  const { rev, by, name, blocks, log, final } = await body(request);

  // Definitivo hay uno solo por ciudad: marcar este desmarca al anterior; desmarcar solo vale si era este.
  if (final === true) setFinalDraft(draft.city, draft.id);
  else if (final === false && getFinalDraft(draft.city) === draft.id) setFinalDraft(draft.city, null);
  if (name !== undefined) {
    const title = cleanName(name);
    if (!title) return fail("Falta el nombre del borrador");
    renameDraft(draft.id, title);
  }
  if (blocks === undefined) return json({ draft: getDraft(draft.id), final: getFinalDraft(draft.city) === draft.id });

  const days = trip.cities.find((c) => c.id === draft.city)!.days.map((d) => d.date);
  const clean = cleanBlocks(blocks, days, cityVoters(trip, draft.city));
  if (!clean) return fail("El borrador tiene bloques que no se entienden");
  if (typeof rev !== "number") return fail("Falta la versión del borrador");
  const saved = saveDraft(draft.id, rev, isMember(by) ? by : null, clean, cleanLog(log, trip.members));
  // Otro guardó en el medio: no se pisa nada, y va de vuelta cómo quedó para que el que edita decida.
  if (!saved.ok) return json({ error: "Alguien más guardó cambios en este borrador.", draft: saved.draft }, 409);
  return json({ draft: saved.draft, final: getFinalDraft(draft.city) === draft.id });
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const draft = await find(ctx);
  if (!draft) return fail("Ese borrador no existe", 404);
  removeDraft(draft.id);
  return json({ ok: true });
}
