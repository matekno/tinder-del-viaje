import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { AddCard } from "./AddCard";

export default async function Page({ params }: PageProps<"/agregar/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <AddCard key={city} trip={trip} city={city} />;
}
