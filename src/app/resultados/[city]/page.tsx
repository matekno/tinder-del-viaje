import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { PhoneResults } from "./PhoneResults";

export default async function Page({ params }: PageProps<"/resultados/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <PhoneResults trip={trip} city={city} />;
}
