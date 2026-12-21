import { connection } from "next/server";
import { journey, papeles, trip } from "@/lib/data";
import { tripItems } from "@/lib/papeles";
import { tripTickets } from "@/lib/tickets";
import { PapersView } from "./PapersView";

export default async function Page() {
  // Las entradas salen del itinerario definitivo de cada ciudad, que está en la base y se puede cambiar: se lee en cada visita.
  await connection();
  const items = tripItems(journey, papeles, tripTickets());
  return <PapersView members={trip.members} items={items} papeles={papeles} pending={journey.pending} />;
}
