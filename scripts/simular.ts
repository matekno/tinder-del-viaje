// Llena la base con votos inventados de los 7 para ensayar la presentación de la tele.
// Pisa los votos que haya. Solo para ensayar: npm run simular (agregá --revelar para revelar todas las ciudades)
import { trip } from "../src/lib/data";
import { db, getCards, saveVote, setRevealed } from "../src/lib/db";
import type { VoteValue } from "../src/lib/types";

const reveal = process.argv.includes("--revelar");
const conn = db();
if (process.env.NODE_ENV === "production" && !process.argv.includes("--forzar")) {
  console.error("Esto pisa votos reales. Si de verdad querés, agregá --forzar.");
  process.exit(1);
}

for (const city of trip.cities) {
  const cards = getCards(city.id);
  const popularity = Object.fromEntries(cards.map((c) => [c.id, Math.random()]));
  for (const member of city.voters ?? trip.members) {
    const taste = Object.fromEntries(cards.map((c) => [c.id, popularity[c.id] * 0.7 + Math.random() * 0.3]));
    const musts = new Set(
      [...cards]
        .sort((a, b) => taste[b.id] - taste[a.id])
        .slice(0, Math.floor(Math.random() * 4))
        .map((c) => c.id),
    );
    for (const card of cards) {
      const t = taste[card.id];
      let value: VoteValue = t > 0.62 ? "si" : t > 0.45 ? "igual" : "no";
      if (Math.random() < 0.12) value = (["si", "igual", "no"] as VoteValue[])[Math.floor(Math.random() * 3)];
      if (musts.has(card.id)) value = "imperdible";
      const variant =
        (value === "si" || value === "imperdible") && card.variants?.length && Math.random() < 0.85
          ? card.variants[Math.floor(Math.random() * card.variants.length)].id
          : null;
      saveVote(member, card.id, value, variant);
    }
  }
  if (reveal) setRevealed(city.id, true);
  console.log(`${city.name}: ${cards.length} cartas x ${(city.voters ?? trip.members).length} personas.`);
}
conn.close();
console.log(reveal ? "Votos inventados y ciudades reveladas." : "Votos inventados. Revelá desde la tele.");
