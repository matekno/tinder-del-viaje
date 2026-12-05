import { notFound } from "next/navigation";
import { isCity, trip } from "@/lib/data";
import { MyVotes } from "./MyVotes";

export default async function Page({ params }: PageProps<"/mis-votos/[city]">) {
  const { city } = await params;
  if (!isCity(city)) notFound();
  return <MyVotes trip={trip} city={city} />;
}
