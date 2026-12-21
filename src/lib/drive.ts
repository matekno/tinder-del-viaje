// Los links de Drive que pega la gente: de ahí sale el id del archivo y una URL limpia. La app nunca abre ni guarda el
// archivo: solo el link. Corre en el celu (para avisar antes de mandar) y en el servidor (que vuelve a revisar).

export type DriveLink = { id: string; url: string };

const HOSTS = ["drive.google.com", "docs.google.com"];
// Los documentos de Google siguen abriendo en su editor; todo lo demás, en el visor de Drive.
const EDITORS = ["document", "spreadsheets", "presentation"];
const ID = /^[A-Za-z0-9_-]{15,}$/;

export function parseDriveLink(text: string): DriveLink | { error: string } {
  // Lo que se pega puede traer texto alrededor (por ejemplo, si se comparte por WhatsApp).
  const raw = text.trim().match(/(?:https?:\/\/)?[^\s"'<>]*google\.com\/[^\s"'<>]*/i)?.[0] ?? text.trim();
  if (!raw) return { error: "Pegá el link del archivo." };
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: "Eso no es un link. En Drive: Compartir → Copiar vínculo, y pegalo acá." };
  }
  const host = u.hostname.toLowerCase();
  if (!HOSTS.includes(host)) return { error: "Tiene que ser un link de Google Drive (drive.google.com o docs.google.com)." };

  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.includes("folders") || parts[0] === "drive") return { error: "Ese es el link de una carpeta. Abrí el archivo y copiá el vínculo de ese archivo." };
  const at = parts.indexOf("d");
  const id = at >= 0 ? parts[at + 1] : u.searchParams.get("id");
  if (!id || !ID.test(id)) return { error: "No encuentro el archivo en ese link. En Drive: Compartir → Copiar vínculo." };

  const editor = host === "docs.google.com" ? parts.find((p) => EDITORS.includes(p)) : undefined;
  const url = editor ? `https://docs.google.com/${editor}/d/${id}/edit` : `https://drive.google.com/file/d/${id}/view`;
  return { id, url };
}
