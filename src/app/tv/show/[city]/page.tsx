import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { Show } from "./Show";

export default async function Page({ params }: PageProps<"/tv/show/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <Show trip={trip} city={city} />;
}
