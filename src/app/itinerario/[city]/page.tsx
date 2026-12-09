import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { ItineraryView } from "./ItineraryView";

export default async function Page({ params }: PageProps<"/itinerario/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <ItineraryView trip={trip} city={city} />;
}
