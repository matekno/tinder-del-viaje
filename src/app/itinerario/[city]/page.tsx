import { notFound } from "next/navigation";
import { isCity, journey, trip } from "@/lib/data";
import { cityAgenda } from "@/lib/schedule";
import { ItineraryView } from "./ItineraryView";

export default async function Page({ params }: PageProps<"/itinerario/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  // Para el editor: quién está a cada hora y los traslados del viaje como bloques fijos.
  const agenda = cityAgenda(journey, trip.cities.find((c) => c.id === city)!);
  return <ItineraryView trip={trip} city={city} agenda={agenda} />;
}
