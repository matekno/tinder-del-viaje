// Busca en Wikipedia la foto principal de cada carta (y las de su collage)
// y las guarda en data/fotos.json. Se corre a mano: npm run fotos
import fs from "node:fs";
import path from "node:path";

const UA = { "User-Agent": "TinderDelViaje/1.0 (app privada de viaje)" };
const WIDTH = 960;

type Card = { id: string; image: { wiki: string | null; file?: string; gallery_wiki?: string[] } };

const root = process.cwd();
const mazo = JSON.parse(fs.readFileSync(path.join(root, "data/mazo.json"), "utf8"));
const cards: Card[] = mazo.cards;

async function pageImages(titles: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < titles.length; i += 40) {
    const chunk = titles.slice(i, i + 40).map((t) => t.replaceAll("_", " "));
    const url =
      "https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&piprop=thumbnail&pilimit=max" +
      `&pithumbsize=${WIDTH}&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(chunk.join("|"))}`;
    const j = await (await fetch(url, { headers: UA })).json();
    const alias: Record<string, string> = {};
    for (const n of j.query.normalized || []) alias[n.from] = n.to;
    for (const r of j.query.redirects || []) alias[r.from] = r.to;
    const byTitle: Record<string, string> = {};
    for (const p of j.query.pages) if (p.thumbnail) byTitle[p.title] = p.thumbnail.source;
    for (const t of chunk) {
      let k = t;
      while (alias[k]) k = alias[k];
      if (byTitle[k]) out[t.replaceAll(" ", "_")] = byTitle[k];
    }
  }
  return out;
}

async function commonsFile(file: string): Promise<string | null> {
  const url =
    "https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url" +
    `&iiurlwidth=${WIDTH}&format=json&formatversion=2&titles=${encodeURIComponent("File:" + file)}`;
  const j = await (await fetch(url, { headers: UA })).json();
  const info = j.query.pages[0]?.imageinfo?.[0];
  return info?.thumburl || info?.url || null;
}

async function main() {
  const titles = new Set<string>();
  for (const c of cards) {
    if (c.image.wiki) titles.add(c.image.wiki);
    for (const g of c.image.gallery_wiki || []) titles.add(g);
  }
  const found = await pageImages([...titles]);

  const result: Record<string, { url: string | null; gallery: string[] }> = {};
  const missing: string[] = [];
  for (const c of cards) {
    let url = c.image.file ? await commonsFile(c.image.file) : null;
    if (!url && c.image.wiki) url = found[c.image.wiki] || null;
    const gallery = [url, ...(c.image.gallery_wiki || []).map((g) => found[g])].filter(
      (u, i, all): u is string => !!u && all.indexOf(u) === i,
    );
    result[c.id] = { url: url || gallery[0] || null, gallery: gallery.length >= 3 ? gallery.slice(0, 4) : [] };
    if (!result[c.id].url) missing.push(c.id);
  }

  fs.writeFileSync(path.join(root, "data/fotos.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(`Fotos: ${cards.length - missing.length} de ${cards.length}. Sin foto: ${missing.join(", ") || "ninguna"}`);
}

main();
