import { connection } from "next/server";
import { journey, trip } from "@/lib/data";
import { currentPapers } from "@/lib/papelesServer";
import { PapersView } from "./PapersView";

export default async function Page() {
  // Las entradas salen del itinerario definitivo de cada ciudad y los links que pega cada uno están en la base: se lee en cada visita.
  await connection();
  const { items, papeles, options } = currentPapers();
  return <PapersView members={trip.members} items={items} papeles={papeles} options={options} pending={journey.pending} />;
}
