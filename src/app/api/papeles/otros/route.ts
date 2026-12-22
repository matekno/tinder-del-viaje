import { body, fail, json } from "@/lib/api";
import { isMember, trip } from "@/lib/data";
import { addPaperLink, widenPaperLink } from "@/lib/db";
import { parseDriveLink } from "@/lib/drive";
import { EXTRAS, PLACE_FOLDER, TITLE_MAX, extraFolder, extraKey, extraOf, oneLine } from "@/lib/papeles";
import { currentPapers } from "@/lib/papelesServer";
import { joinEs } from "@/lib/ui";

export const dynamic = "force-dynamic";

// "Agregar otra cosa": un papel que el viaje no pide (una reserva, una entrada, otro documento), con su nombre, de qué
// lugar es y para quiénes. Igual que los demás, el archivo está en Drive y acá solo se guarda el link. Se borra con
// DELETE /api/papeles/links.
export async function POST(request: Request) {
  const { by, kind, title, place, url, who } = await body(request);
  if (!isMember(by)) return fail("¿Quién sos? Elegilo en la pantalla de inicio.");
  const type = EXTRAS.find((x) => x.id === kind);
  if (!type) return fail("Elegí qué es: una reserva, una entrada, un documento…");
  const name = oneLine(title, TITLE_MAX);
  if (name.length < 2) return fail("Ponele un nombre, así los demás saben qué es.");
  if (place != null && !(typeof place === "string" && Object.hasOwn(PLACE_FOLDER, place))) return fail("Ese lugar no está en el viaje.");
  if (!Array.isArray(who) || !who.length || !who.every(isMember)) return fail("Elegí para quiénes es.");
  const people = trip.members.filter((m) => who.includes(m));
  const link = parseDriveLink(typeof url === "string" ? url : "");
  if ("error" in link) return fail(link.error);

  // El mismo archivo no se carga dos veces: si ya estaba, se suman las personas que faltaban.
  const { papeles } = currentPapers();
  const same = papeles.files.filter((f) => f.url === link.url);
  const fresh = people.filter((m) => !same.some((f) => f.who.includes(m)));
  if (!fresh.length) return fail(`Ese archivo ya estaba cargado para ${joinEs(people)}, como "${same[0].label}".`, 409);
  const extra = same.find((f) => f.added && extraOf(f));
  if (extra) {
    widenPaperLink(extra.id, trip.members.filter((m) => extra.who.includes(m) || fresh.includes(m)));
    return json({ ok: true });
  }

  const folder = extraFolder(papeles, typeof place === "string" ? place : null, people).name;
  return json({ file: addPaperLink({ paper: extraKey(type.id), driveId: link.id, url: link.url, label: name, folder, who: fresh }, by) });
}
