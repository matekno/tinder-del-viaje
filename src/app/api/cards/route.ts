import crypto from "node:crypto";
import { isCity, isMember, seedCards, transport, trip } from "@/lib/data";
import {
  addExtraCard,
  cardIdExists,
  countExtraCards,
  getCard,
  getCards,
  getExtraOwner,
  isRevealed,
  revealedAt,
  publicCard,
  removeExtraCard,
  updateExtraCard,
} from "@/lib/db";
import { body, fail, isAdmin, json } from "@/lib/api";
import { EXTRA_LIMIT_PER_CITY, cardFromExtra, parseExtra, sameName } from "@/lib/extra";
import { CITY_NAMES, canVote } from "@/lib/ui";
import type { CityId } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (!isCity(city)) return fail("Ciudad inválida");
  const revealed = isRevealed(city);
  return json({ revealed, revealed_at: revealedAt(city), cards: getCards(city).map((c) => publicCard(c, revealed)) });
}

const hashToken = (token: string) => "app:" + crypto.createHash("sha256").update(token).digest("hex");

function slug(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "carta"
  );
}

// No se geolocaliza nada afuera: la carta va al centro de su zona, corrida un poco para que no se pisen.
function zoneSpot(city: CityId, zone: string, id: string): [number, number] {
  const pts = seedCards.filter((c) => c.city === city && c.zone === zone).map((c) => [c.lat, c.lng]);
  if (!pts.length) pts.push(...transport.stations[city].filter((s) => s.zones.includes(zone)).map((s) => [s.lat, s.lng]));
  const base = trip.cities.find((c) => c.id === city)!.base;
  const [lat, lng] = pts.length ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] : [base.lat, base.lng];
  const h = parseInt(crypto.createHash("sha1").update(id).digest("hex").slice(0, 8), 16);
  const angle = ((h % 360) * Math.PI) / 180;
  const meters = 120 + ((h >>> 9) % 180);
  return [lat + (meters * Math.cos(angle)) / 111320, lng + (meters * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180))];
}

function duplicate(city: CityId, name: string, exceptId?: string) {
  return getCards(city).find((c) => c.id !== exceptId && sameName(c.name, name));
}

export async function POST(request: Request) {
  const data = await body(request);
  if (!isMember(data.member)) return fail("Elegí quién sos primero");
  if (!isCity(data.city)) return fail("Ciudad inválida");
  const city = data.city;
  if (!canVote(trip, data.member, city)) return fail(`No votás en ${CITY_NAMES[city]}.`, 403);
  if (isRevealed(city)) return fail(`${CITY_NAMES[city]} ya se reveló: no se pueden sumar cartas.`, 409);
  if (countExtraCards(city) >= EXTRA_LIMIT_PER_CITY) return fail(`Ya hay ${EXTRA_LIMIT_PER_CITY} cartas agregadas en ${CITY_NAMES[city]}.`, 409);
  const input = parseExtra(data, trip.zones[city]);
  if (typeof input === "string") return fail(input);
  const dup = duplicate(city, input.name);
  if (dup) return fail(`Ya hay una carta que se llama "${dup.name}".`, 409);

  let id = `extra-${slug(input.name)}`;
  while (cardIdExists(id)) id = `extra-${slug(input.name)}-${crypto.randomBytes(2).toString("hex")}`;
  const currency = trip.cities.find((c) => c.id === city)!.currency;
  const card = cardFromExtra(id, city, currency, input, zoneSpot(city, input.zone, id));
  const token = crypto.randomBytes(18).toString("base64url");
  addExtraCard(card, hashToken(token));
  return json({ card, token });
}

// Editar o sacar: solo el celu que la agregó (tiene el código) o el admin.
function check(request: Request, data: Record<string, unknown>) {
  const id = typeof data.id === "string" ? data.id : "";
  const owner = getExtraOwner(id);
  const card = owner ? getCard(id) : null;
  if (!owner || !card) return { error: fail("Esa carta ya no está", 404) };
  const admin = isAdmin(request);
  const mine = typeof data.token === "string" && data.token.length > 0 && hashToken(data.token) === owner;
  if (!admin && !mine) return { error: fail("Solo se puede cambiar desde el celu que la agregó", 403) };
  return { card, admin };
}

export async function PUT(request: Request) {
  const data = await body(request);
  const res = check(request, data);
  if ("error" in res) return res.error;
  const { card } = res;
  if (isRevealed(card.city)) return fail(`${CITY_NAMES[card.city]} ya se reveló: la carta no se puede cambiar.`, 409);
  const input = parseExtra(data, trip.zones[card.city]);
  if (typeof input === "string") return fail(input);
  const dup = duplicate(card.city, input.name, card.id);
  if (dup) return fail(`Ya hay una carta que se llama "${dup.name}".`, 409);
  const at: [number, number] = input.zone === card.zone ? [card.lat, card.lng] : zoneSpot(card.city, input.zone, card.id);
  const updated = cardFromExtra(card.id, card.city, card.price.currency, input, at);
  updateExtraCard(updated);
  return json({ card: updated });
}

export async function DELETE(request: Request) {
  const data = await body(request);
  const res = check(request, data);
  if ("error" in res) return res.error;
  const { card, admin } = res;
  if (!admin && isRevealed(card.city)) return fail(`${CITY_NAMES[card.city]} ya se reveló: la carta no se puede sacar.`, 409);
  removeExtraCard(card.id);
  return json({ ok: true });
}
