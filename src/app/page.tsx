import { journey, trip } from "@/lib/data";
import { cityAgenda } from "@/lib/schedule";
import { Home } from "./Home";

export default function Page() {
  // La agenda de cada ciudad (quién está a cada hora y los traslados): hace falta para leer un itinerario definitivo.
  const agendas = Object.fromEntries(trip.cities.map((c) => [c.id, cityAgenda(journey, c)]));
  return <Home trip={trip} agendas={agendas} />;
}
