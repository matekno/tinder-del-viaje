import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CITY_IDS, photos, seedCards, trip } from "./data";
import type { Block, Draft, DraftMeta, LogEntry } from "./draft";
import type { CardNote, CardNotes } from "./notes";
import type { Marks, NotNeeded, PaperFile } from "./papeles";
import type { Card, CityId, Decision, DecisionStatus, MyVote, VoteValue } from "./types";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  data TEXT NOT NULL,
  sort_seed INTEGER NOT NULL,
  created_by TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS votes (
  member TEXT NOT NULL,
  card_id TEXT NOT NULL,
  value TEXT NOT NULL,
  variant TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member, card_id)
);
CREATE TABLE IF NOT EXISTS state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
  card_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  variant TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  name TEXT NOT NULL,
  author TEXT,
  rev INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  data TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS card_notes (
  card_id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE TABLE IF NOT EXISTS paper_links (
  id TEXT PRIMARY KEY,
  paper TEXT NOT NULL,
  drive_id TEXT NOT NULL,
  url TEXT NOT NULL,
  label TEXT NOT NULL,
  folder TEXT NOT NULL,
  who TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT,
  deleted_at TEXT,
  deleted_by TEXT
);
CREATE TABLE IF NOT EXISTS paper_skips (
  paper TEXT NOT NULL,
  member TEXT NOT NULL,
  why TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (paper, member)
);
`;

const globalForDb = globalThis as unknown as { viajeDb?: Database.Database };

export function db(): Database.Database {
  if (globalForDb.viajeDb) return globalForDb.viajeDb;
  const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "db", "viaje.sqlite");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const conn = new Database(file);
  conn.pragma("journal_mode = WAL");
  conn.pragma("busy_timeout = 5000");
  conn.exec(SCHEMA);
  seed(conn);
  globalForDb.viajeDb = conn;
  return conn;
}

function hash(s: string) {
  return crypto.createHash("sha1").update(s).digest("hex");
}

// Upsert de las cartas del mazo. Nunca borra votos: las cartas que ya no están quedan inactivas.
export function seed(conn: Database.Database, force = false) {
  const signature = hash(JSON.stringify(seedCards) + JSON.stringify(photos));
  const current = conn.prepare("SELECT value FROM state WHERE key = 'seed:hash'").get() as { value: string } | undefined;
  if (!force && current?.value === signature) return 0;

  const upsert = conn.prepare(`
    INSERT INTO cards (id, city, data, sort_seed, created_by, active) VALUES (@id, @city, @data, @sort_seed, NULL, 1)
    ON CONFLICT(id) DO UPDATE SET city = excluded.city, data = excluded.data, sort_seed = excluded.sort_seed, active = 1
  `);
  const run = conn.transaction(() => {
    for (const card of seedCards) {
      const photo = photos[card.id];
      const data: Card = { ...card, image: { ...card.image, url: photo?.url ?? null, gallery: photo?.gallery ?? [] } };
      upsert.run({ id: card.id, city: card.city, data: JSON.stringify(data), sort_seed: parseInt(hash(card.id).slice(0, 8), 16) });
    }
    const ids = seedCards.map((c) => c.id);
    conn.prepare(`UPDATE cards SET active = 0 WHERE created_by IS NULL AND id NOT IN (${ids.map(() => "?").join(",")})`).run(...ids);
    conn.prepare("INSERT INTO state (key, value) VALUES ('seed:hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(signature);
  });
  run();
  return seedCards.length;
}

// ---------- Cartas ----------

// Primero las del mazo (por id) y al final las agregadas desde la app, en el orden en que se sumaron.
export function getCards(city: CityId): Card[] {
  const rows = db()
    .prepare(
      `SELECT data FROM cards WHERE city = ? AND active = 1
       ORDER BY created_by IS NOT NULL, CASE WHEN created_by IS NULL THEN id END, sort_seed, id`,
    )
    .all(city) as { data: string }[];
  return rows.map((r) => JSON.parse(r.data) as Card);
}

export function getCard(id: string): Card | null {
  const row = db().prepare("SELECT data FROM cards WHERE id = ? AND active = 1").get(id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as Card) : null;
}

// ---------- Cartas agregadas desde la app ----------
// created_by guarda "app:" + el hash de un código que solo tiene el celu que la creó (para poder editarla).
// Nunca guarda quién fue.

export function addExtraCard(card: Card, owner: string) {
  db()
    .prepare("INSERT INTO cards (id, city, data, sort_seed, created_by, active) VALUES (?, ?, ?, ?, ?, 1)")
    .run(card.id, card.city, JSON.stringify(card), Date.now(), owner);
}

export function updateExtraCard(card: Card) {
  db().prepare("UPDATE cards SET data = ? WHERE id = ? AND created_by IS NOT NULL AND active = 1").run(JSON.stringify(card), card.id);
}

export function getExtraOwner(id: string): string | null {
  const row = db().prepare("SELECT created_by FROM cards WHERE id = ? AND active = 1 AND created_by IS NOT NULL").get(id) as
    | { created_by: string }
    | undefined;
  return row?.created_by ?? null;
}

export function countExtraCards(city: CityId) {
  const row = db().prepare("SELECT COUNT(*) AS n FROM cards WHERE city = ? AND active = 1 AND created_by IS NOT NULL").get(city) as { n: number };
  return row.n;
}

export function cardIdExists(id: string) {
  return !!db().prepare("SELECT 1 FROM cards WHERE id = ?").get(id);
}

// Queda inactiva: los votos no se borran pero dejan de contar.
export function removeExtraCard(id: string) {
  const conn = db();
  conn.transaction(() => {
    conn.prepare("UPDATE cards SET active = 0 WHERE id = ? AND created_by IS NOT NULL").run(id);
    conn.prepare("DELETE FROM decisions WHERE card_id = ?").run(id);
  })();
}

export function publicCard(card: Card, revealed: boolean): Card {
  if (revealed) return card;
  const copy = { ...card };
  delete copy.hidden;
  return copy;
}

// ---------- Estado ----------

export function isRevealed(city: CityId) {
  const row = db().prepare("SELECT value FROM state WHERE key = ?").get(`revealed:${city}`) as { value: string } | undefined;
  return row?.value === "1";
}

export function setRevealed(city: CityId, revealed: boolean) {
  db()
    .prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(`revealed:${city}`, revealed ? "1" : "0");
  if (revealed) revealedAt(city);
  else db().prepare("DELETE FROM state WHERE key = ?").run(`revealed_at:${city}`);
}

// Desde cuándo está revelada (null si no lo está). Los votos de antes quedan cerrados; las cartas que
// alguien no votó (por ejemplo, las que se sumaron después) se pueden votar igual, y esos votos se pueden cambiar.
// Las ciudades reveladas antes de que existiera esta fecha la toman la primera vez que se pregunta.
export function revealedAt(city: CityId): string | null {
  if (!isRevealed(city)) return null;
  const key = `revealed_at:${city}`;
  const row = db().prepare("SELECT value FROM state WHERE key = ?").get(key) as { value: string } | undefined;
  if (row) return row.value;
  const now = new Date().toISOString();
  db().prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").run(key, now);
  return now;
}

// ---------- Itinerario guardado (uno por ciudad, compartido por todo el grupo) ----------

export function getSavedItinerary(city: CityId): unknown | null {
  const row = db().prepare("SELECT value FROM state WHERE key = ?").get(`itinerario:${city}`) as { value: string } | undefined;
  return row ? JSON.parse(row.value) : null;
}

export function saveItinerary(city: CityId, data: unknown) {
  db()
    .prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(`itinerario:${city}`, JSON.stringify(data));
}

export function deleteSavedItinerary(city?: CityId) {
  if (city) db().prepare("DELETE FROM state WHERE key = ?").run(`itinerario:${city}`);
  else db().prepare("DELETE FROM state WHERE key LIKE 'itinerario:%'").run();
}

// ---------- Borradores del itinerario ----------
// La recomendación (arriba) se puede volver a generar cuando quieran: los borradores no se tocan nunca desde ahí.
// Cada guardado sube rev; si alguien guarda con un rev viejo es que otro editó en el medio, y no se pisa nada.

type DraftRow = { id: string; city: CityId; name: string; author: string | null; rev: number; created_at: string; updated_at: string; updated_by: string | null; count?: number; data?: string };

const META = "id, city, name, author, rev, created_at, updated_at, updated_by";

function draftMeta(r: DraftRow): DraftMeta {
  return { id: r.id, city: r.city, name: r.name, author: r.author, rev: r.rev, createdAt: r.created_at, updatedAt: r.updated_at, updatedBy: r.updated_by, count: r.count ?? 0 };
}

export function listDrafts(city: CityId): DraftMeta[] {
  const rows = db()
    .prepare(`SELECT ${META}, json_array_length(data, '$.blocks') AS count FROM drafts WHERE city = ? AND deleted_at IS NULL ORDER BY created_at, id`)
    .all(city) as DraftRow[];
  return rows.map(draftMeta);
}

export function getDraft(id: string): Draft | null {
  const row = db().prepare(`SELECT ${META}, data FROM drafts WHERE id = ? AND deleted_at IS NULL`).get(id) as DraftRow | undefined;
  if (!row) return null;
  const data = JSON.parse(row.data!) as { blocks: Block[]; log: LogEntry[] };
  return { ...draftMeta(row), count: data.blocks.length, blocks: data.blocks, log: data.log ?? [] };
}

export function createDraft(city: CityId, name: string, author: string | null, blocks: Block[], log: LogEntry[]): Draft {
  const id = crypto.randomBytes(6).toString("hex");
  const now = new Date().toISOString();
  db()
    .prepare("INSERT INTO drafts (id, city, name, author, rev, created_at, updated_at, updated_by, data) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)")
    .run(id, city, name, author, now, now, author, JSON.stringify({ blocks, log }));
  return getDraft(id)!;
}

// Guarda solo si nadie guardó desde ese rev. Devuelve cómo quedó (o cómo está, si hubo choque).
export function saveDraft(id: string, rev: number, by: string | null, blocks: Block[], log: LogEntry[]): { ok: boolean; draft: Draft | null } {
  const done = db()
    .prepare("UPDATE drafts SET data = ?, rev = rev + 1, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ? AND deleted_at IS NULL")
    .run(JSON.stringify({ blocks, log }), new Date().toISOString(), by, id, rev);
  return { ok: done.changes === 1, draft: getDraft(id) };
}

// El nombre no cambia el rev: no tiene por qué chocar con quien está editando los bloques.
export function renameDraft(id: string, name: string) {
  db().prepare("UPDATE drafts SET name = ? WHERE id = ? AND deleted_at IS NULL").run(name, id);
}

export function removeDraft(id: string) {
  const conn = db();
  conn.transaction(() => {
    conn.prepare("UPDATE drafts SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").run(new Date().toISOString(), id);
    conn.prepare("DELETE FROM state WHERE key LIKE 'definitivo:%' AND value = ?").run(id);
  })();
}

// El borrador marcado como definitivo en esa ciudad (uno solo).
export function getFinalDraft(city: CityId): string | null {
  const row = db().prepare("SELECT value FROM state WHERE key = ?").get(`definitivo:${city}`) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setFinalDraft(city: CityId, id: string | null) {
  if (!id) db().prepare("DELETE FROM state WHERE key = ?").run(`definitivo:${city}`);
  else
    db()
      .prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(`definitivo:${city}`, id);
}

// ---------- Notas de cada carta (valen para todos los planes) ----------
// Se guardan solo si nadie la cambió desde que el otro empezó a escribir: si no, va de vuelta cómo está y no se pisa nada.

type NoteRow = { card_id: string; text: string; updated_at: string; updated_by: string | null };
const toNote = (r: NoteRow): CardNote => ({ text: r.text, by: r.updated_by, at: r.updated_at });

export function getCardNotes(city: CityId): CardNotes {
  const rows = db()
    .prepare("SELECT n.card_id, n.text, n.updated_at, n.updated_by FROM card_notes n JOIN cards c ON c.id = n.card_id WHERE c.city = ? AND c.active = 1")
    .all(city) as NoteRow[];
  return Object.fromEntries(rows.map((r) => [r.card_id, toNote(r)]));
}

function getCardNote(cardId: string): CardNote | null {
  const row = db().prepare("SELECT card_id, text, updated_at, updated_by FROM card_notes WHERE card_id = ?").get(cardId) as NoteRow | undefined;
  return row ? toNote(row) : null;
}

// base: el texto que había cuando empezó a escribir. Un texto vacío borra la nota.
export function saveCardNote(cardId: string, text: string, base: string, by: string | null): { ok: boolean; note: CardNote | null } {
  const conn = db();
  return conn.transaction(() => {
    const now = getCardNote(cardId);
    if ((now?.text ?? "") === text) return { ok: true, note: now };
    if ((now?.text ?? "") !== base) return { ok: false, note: now };
    if (!text) conn.prepare("DELETE FROM card_notes WHERE card_id = ?").run(cardId);
    else
      conn
        .prepare(
          `INSERT INTO card_notes (card_id, text, updated_at, updated_by) VALUES (?, ?, ?, ?)
           ON CONFLICT(card_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        )
        .run(cardId, text, new Date().toISOString(), by);
    return { ok: true, note: getCardNote(cardId) };
  })();
}

// ---------- Papeles marcados desde la app ----------
// Los archivos viven en Drive: acá queda solo el link que pegó alguien, de qué papel es y a quiénes cubre. Se suma al
// mapa de Drive (data/papeles.json). Un link borrado queda marcado, no se pierde. "No hace falta" es uno por persona y papel.

type LinkRow = { id: string; paper: string; url: string; label: string; folder: string; who: string; created_at: string; created_by: string | null };

const toFile = (r: LinkRow): PaperFile => ({
  id: r.id,
  url: r.url,
  label: r.label,
  folder: r.folder,
  who: JSON.parse(r.who) as string[],
  for: [r.paper],
  added: { by: r.created_by, at: r.created_at },
});

export function getPaperMarks(): Marks {
  const conn = db();
  const links = conn
    .prepare("SELECT id, paper, url, label, folder, who, created_at, created_by FROM paper_links WHERE deleted_at IS NULL ORDER BY created_at, id")
    .all() as LinkRow[];
  const skips = conn.prepare("SELECT paper, member, why FROM paper_skips ORDER BY updated_at, member").all() as { paper: string; member: string; why: string }[];
  return {
    files: links.map(toFile),
    skips: skips.map((s): NotNeeded => ({ for: s.paper, who: [s.member], why: s.why })),
  };
}

// Si ese mismo archivo de Drive ya se pegó para ese papel: es uno solo, y a quiénes cubre se va ampliando.
export function findPaperLink(paper: string, driveId: string): { id: string; who: string[] } | null {
  const row = db().prepare("SELECT id, who FROM paper_links WHERE paper = ? AND drive_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1").get(paper, driveId) as
    | { id: string; who: string }
    | undefined;
  return row ? { id: row.id, who: JSON.parse(row.who) as string[] } : null;
}

export function widenPaperLink(id: string, who: string[]) {
  db().prepare("UPDATE paper_links SET who = ? WHERE id = ? AND deleted_at IS NULL").run(JSON.stringify(who), id);
}

export function addPaperLink(link: { paper: string; driveId: string; url: string; label: string; folder: string; who: string[] }, by: string): PaperFile {
  const row: LinkRow = {
    id: `app-${crypto.randomBytes(6).toString("hex")}`,
    paper: link.paper,
    url: link.url,
    label: link.label,
    folder: link.folder,
    who: JSON.stringify(link.who),
    created_at: new Date().toISOString(),
    created_by: by,
  };
  db()
    .prepare("INSERT INTO paper_links (id, paper, drive_id, url, label, folder, who, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(row.id, row.paper, link.driveId, row.url, row.label, row.folder, row.who, row.created_at, row.created_by);
  return toFile(row);
}

// Solo los links que se pegaron desde la app: los del mapa de Drive se cambian volviendo a leer la carpeta.
export function removePaperLink(id: string, by: string) {
  const done = db().prepare("UPDATE paper_links SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL").run(new Date().toISOString(), by, id);
  return done.changes === 1;
}

// Qué paradas del itinerario llevan comprobante, más allá de lo que diga la carta ("hay que reservar"): true sí, false no.
// Se guarda por carta, así vale para todas las veces que se va.
const CHOICE = "comprobante:";
export function getTicketChoices(): Record<string, boolean> {
  const rows = db().prepare("SELECT key, value FROM state WHERE key LIKE ?").all(`${CHOICE}%`) as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key.slice(CHOICE.length), r.value === "si"]));
}

export function setTicketChoice(card: string, needs: boolean | null) {
  if (needs === null) db().prepare("DELETE FROM state WHERE key = ?").run(CHOICE + card);
  else
    db()
      .prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(CHOICE + card, needs ? "si" : "no");
}

export function setPaperSkips(paper: string, who: string[], why: string, by: string) {
  const conn = db();
  const upsert = conn.prepare(
    `INSERT INTO paper_skips (paper, member, why, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(paper, member) DO UPDATE SET why = excluded.why, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  );
  const now = new Date().toISOString();
  conn.transaction(() => {
    for (const m of who) upsert.run(paper, m, why, now, by);
  })();
}

export function removePaperSkip(paper: string, member: string) {
  return db().prepare("DELETE FROM paper_skips WHERE paper = ? AND member = ?").run(paper, member).changes === 1;
}

// ---------- Votos ----------

export function getMyVotes(member: string, city: CityId): Record<string, MyVote & { updated_at: string }> {
  const rows = db()
    .prepare(
      `SELECT v.card_id, v.value, v.variant, v.updated_at FROM votes v
       JOIN cards c ON c.id = v.card_id WHERE v.member = ? AND c.city = ? AND c.active = 1`,
    )
    .all(member, city) as { card_id: string; value: VoteValue; variant: string | null; updated_at: string }[];
  return Object.fromEntries(rows.map((r) => [r.card_id, { value: r.value, variant: r.variant, updated_at: r.updated_at }]));
}

export function getCityVotes(city: CityId) {
  return db()
    .prepare(
      `SELECT v.member, v.card_id, v.value, v.variant FROM votes v
       JOIN cards c ON c.id = v.card_id WHERE c.city = ? AND c.active = 1`,
    )
    .all(city) as { member: string; card_id: string; value: VoteValue; variant: string | null }[];
}

export function countMusts(member: string, city: CityId, exceptCardId: string) {
  const row = db()
    .prepare(
      `SELECT COUNT(*) AS n FROM votes v JOIN cards c ON c.id = v.card_id
       WHERE v.member = ? AND c.city = ? AND c.active = 1 AND v.value = 'imperdible' AND v.card_id != ?`,
    )
    .get(member, city, exceptCardId) as { n: number };
  return row.n;
}

export function saveVote(member: string, cardId: string, value: VoteValue, variant: string | null) {
  db()
    .prepare(
      `INSERT INTO votes (member, card_id, value, variant, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(member, card_id) DO UPDATE SET value = excluded.value, variant = excluded.variant, updated_at = excluded.updated_at`,
    )
    .run(member, cardId, value, variant, new Date().toISOString());
}

export function getVote(member: string, cardId: string) {
  return db().prepare("SELECT value, variant, updated_at FROM votes WHERE member = ? AND card_id = ?").get(member, cardId) as
    | { value: VoteValue; variant: string | null; updated_at: string }
    | undefined;
}

export function deleteVote(member: string, cardId: string) {
  db().prepare("DELETE FROM votes WHERE member = ? AND card_id = ?").run(member, cardId);
}

export function getProgress() {
  const totals = db().prepare("SELECT city, COUNT(*) AS n FROM cards WHERE active = 1 GROUP BY city").all() as { city: CityId; n: number }[];
  const voted = db()
    .prepare(
      `SELECT v.member, c.city, COUNT(*) AS n FROM votes v JOIN cards c ON c.id = v.card_id
       WHERE c.active = 1 GROUP BY v.member, c.city`,
    )
    .all() as { member: string; city: CityId; n: number }[];
  const total = Object.fromEntries(totals.map((t) => [t.city, t.n])) as Record<CityId, number>;
  const members: Record<string, Record<CityId, number>> = {};
  for (const m of trip.members) members[m] = Object.fromEntries(CITY_IDS.map((c) => [c, 0])) as Record<CityId, number>;
  for (const v of voted) if (members[v.member]) members[v.member][v.city] = v.n;
  return { total, members };
}

export function resetVotes(city?: CityId) {
  const conn = db();
  conn.transaction(() => {
    if (city) {
      conn.prepare("DELETE FROM votes WHERE card_id IN (SELECT id FROM cards WHERE city = ?)").run(city);
      conn.prepare("DELETE FROM decisions WHERE card_id IN (SELECT id FROM cards WHERE city = ?)").run(city);
      setRevealed(city, false);
      deleteSavedItinerary(city);
    } else {
      conn.prepare("DELETE FROM votes").run();
      conn.prepare("DELETE FROM decisions").run();
      for (const c of CITY_IDS) setRevealed(c, false);
      deleteSavedItinerary();
    }
  })();
}

// ---------- Mesa de decisión ----------

export function getDecisions(city: CityId): Record<string, Decision> {
  const rows = db()
    .prepare(
      `SELECT d.card_id, d.status, d.variant FROM decisions d JOIN cards c ON c.id = d.card_id WHERE c.city = ?`,
    )
    .all(city) as { card_id: string; status: DecisionStatus; variant: string | null }[];
  return Object.fromEntries(rows.map((r) => [r.card_id, { status: r.status, variant: r.variant }]));
}

export function saveDecision(cardId: string, status: DecisionStatus | null, variant: string | null) {
  if (!status) {
    db().prepare("DELETE FROM decisions WHERE card_id = ?").run(cardId);
    return;
  }
  db()
    .prepare(
      `INSERT INTO decisions (card_id, status, variant, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(card_id) DO UPDATE SET status = excluded.status, variant = excluded.variant, updated_at = excluded.updated_at`,
    )
    .run(cardId, status, variant, new Date().toISOString());
}
