import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CITY_IDS, photos, seedCards, trip } from "./data";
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
