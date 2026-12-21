// Datos estáticos del viaje. Solo se importa desde el servidor:
// el mazo tiene la parte "hidden" que no puede llegar al celu mientras se vota.
import mazo from "../../data/mazo.json";
import fotos from "../../data/fotos.json";
import transporte from "../../data/transporte.json";
import viaje from "../../data/viaje.json";
import papelesData from "../../data/papeles.json";
import type { Journey } from "./journey";
import type { DriveMap } from "./papeles";
import { withSchedule } from "./schedule";
import type { Card, CityId, Transport, Trip } from "./types";

export const journey = viaje as unknown as Journey;
// El mapa de la carpeta de Drive (los archivos viven allá, no en la app). Lo que se marca desde la app se suma en papelesServer.ts.
export const driveMap = papelesData as unknown as DriveMap;
// Los días y los votantes de cada ciudad salen del viaje real; el mazo solo aporta los datos de cada día (qué abre, qué cierra).
const deck = mazo.trip as unknown as Trip;
export const trip: Trip = { ...deck, cities: deck.cities.map((c) => withSchedule(journey, c)) };
export const seedCards = mazo.cards as unknown as Card[];
export const photos = fotos as Record<string, { url: string | null; gallery: string[] }>;
export const transport = transporte as unknown as Transport;
export const mazoVersion = `${mazo.version}-${mazo.generated}`;

export const CITY_IDS: CityId[] = ["londres", "liverpool", "paris", "berlin", "praga", "budapest"];

export function isCity(x: unknown): x is CityId {
  return typeof x === "string" && (CITY_IDS as string[]).includes(x);
}

export function isMember(x: unknown): x is string {
  return typeof x === "string" && trip.members.includes(x);
}
