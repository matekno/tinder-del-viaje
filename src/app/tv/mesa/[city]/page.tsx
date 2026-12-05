import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { Mesa } from "./Mesa";

export default async function Page({ params }: PageProps<"/tv/mesa/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <Mesa trip={trip} city={city} />;
}
