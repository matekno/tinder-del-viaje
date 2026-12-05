import { photos, seedCards, trip } from "@/lib/data";
import type { Card } from "@/lib/types";
import { TvHome } from "./TvHome";

function sample(id: string): Card {
  const card = seedCards.find((c) => c.id === id)!;
  const copy: Card = { ...card, image: { ...card.image, url: photos[id]?.url, gallery: photos[id]?.gallery } };
  delete copy.hidden;
  return copy;
}

export default async function Page({ searchParams }: PageProps<"/tv">) {
  const lobby = "lobby" in (await searchParams);
  return <TvHome trip={trip} lobby={lobby} samples={{ swipe: sample("paseo-westminster"), variants: sample("torre-eiffel-subir"), flip: sample("notting-hill") }} />;
}
