// Datos estáticos del viaje. Solo se importa desde el servidor:
// el mazo tiene la parte "hidden" que no puede llegar al celu mientras se vota.
import mazo from "../../data/mazo.json";
import fotos from "../../data/fotos.json";
import transporte from "../../data/transporte.json";
import viaje from "../../data/viaje.json";
import type { Journey } from "./journey";
import type { Card, CityId, Transport, Trip } from "./types";

export const trip = mazo.trip as unknown as Trip;
export const seedCards = mazo.cards as unknown as Card[];
export const photos = fotos as Record<string, { url: string | null; gallery: string[] }>;
export const transport = transporte as unknown as Transport;
export const journey = viaje as unknown as Journey;
export const mazoVersion = `${mazo.version}-${mazo.generated}`;

export const CITY_IDS: CityId[] = ["londres", "liverpool", "paris", "berlin", "praga", "budapest"];

export function isCity(x: unknown): x is CityId {
  return typeof x === "string" && (CITY_IDS as string[]).includes(x);
}

export function isMember(x: unknown): x is string {
  return typeof x === "string" && trip.members.includes(x);
}
