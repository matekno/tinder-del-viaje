import { body, fail, json } from "@/lib/api";
import { isMember, trip } from "@/lib/data";
import { addPaperLink, findPaperLink, removePaperLink, widenPaperLink } from "@/lib/db";
import { parseDriveLink } from "@/lib/drive";
import { LABEL_MAX, folderOf, labelsFor, oneLine, paperOf } from "@/lib/papeles";
import { currentPapers } from "@/lib/papelesServer";
import { joinEs } from "@/lib/ui";

export const dynamic = "force-dynamic";

// "Ya lo subí": el link de un archivo que alguien subió a Drive, para un papel y las personas a las que cubre.
// Nunca se baja ni se guarda el archivo: solo el link, normalizado.
export async function POST(request: Request) {
  const { by, paper, url, label, who } = await body(request);
  if (!isMember(by)) return fail("¿Quién sos? Elegilo en la pantalla de inicio.");
  const { papeles, items } = currentPapers();
  const it = items.find((x) => x.key === paper);
  if (!it) return fail("Ese papel ya no está en el viaje.", 404);
  if (!Array.isArray(who) || !who.length || !who.every((m) => typeof m === "string" && it.who.includes(m)))
    return fail("Elegí a quiénes cubre (de los que necesitan este papel).");
  const people = it.who.filter((m) => who.includes(m));
  if (it.kind === "doc" && people.length !== 1) return fail("Los documentos son de a uno: cada uno el suyo.");
  const link = parseDriveLink(typeof url === "string" ? url : "");
  if ("error" in link) return fail(link.error);

  // El mismo archivo en el mismo papel va una sola vez: si ya lo había pegado alguien, se suman las personas a ese link.
  const saved = paperOf(it.key);
  const same = findPaperLink(saved, link.id);
  const covered = new Set([...papeles.files.filter((f) => f.id === link.id && f.for.includes(saved)).flatMap((f) => f.who), ...(same?.who ?? [])]);
  const fresh = people.filter((m) => !covered.has(m));
  if (!fresh.length) return fail(`Ese archivo ya estaba cargado para ${joinEs(people)}.`, 409);
  if (same) {
    widenPaperLink(same.id, trip.members.filter((m) => same.who.includes(m) || fresh.includes(m)));
    return json({ ok: true });
  }

  const file = addPaperLink(
    {
      paper: saved,
      driveId: link.id,
      url: link.url,
      label: oneLine(label, LABEL_MAX) || labelsFor(it)[0],
      folder: folderOf(papeles, it, it.kind === "doc" ? fresh[0] : null).name,
      who: fresh,
    },
    by,
  );
  return json({ file });
}

// Borra un link mal cargado. Solo los que se pegaron desde la app; el archivo en Drive no se toca.
export async function DELETE(request: Request) {
  const { by, id } = await body(request);
  if (!isMember(by)) return fail("¿Quién sos? Elegilo en la pantalla de inicio.");
  if (typeof id !== "string" || !id.startsWith("app-")) return fail("Ese link no se puede borrar desde acá.");
  if (!removePaperLink(id, by)) return fail("Ese link ya no estaba.", 404);
  return json({ ok: true });
}
