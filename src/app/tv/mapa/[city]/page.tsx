import { notFound } from "next/navigation";
import { MapView } from "@/components/map/MapView";
import { isCity, transport, trip } from "@/lib/data";

export default async function Page({ params }: PageProps<"/tv/mapa/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  const t = { lines: transport.lines[city], stations: transport.stations[city].filter((s) => s.zones.length > 0), access: transport.access[city] };
  return <MapView trip={trip} city={city} transport={t} tv />;
}
