import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { SwipeDeck } from "./SwipeDeck";

export default async function Page({ params }: PageProps<"/votar/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <SwipeDeck trip={trip} city={city} />;
}
