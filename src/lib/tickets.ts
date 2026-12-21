// Las entradas y turnos que hay que sacar, según el itinerario definitivo de cada ciudad: lo mismo que la lista
// "Para reservar" del itinerario, con quiénes van a cada una. Solo corre en el servidor (lee la base).
import { journey, trip } from "./data";
import { getCardNotes, getCards, getCityVotes, getDraft, getFinalDraft } from "./db";
import { cardOf, goers, makeCtx, variantFor } from "./draft";
import { fmt } from "./itinerary";
import type { Ticket } from "./papeles";
import { computeResults } from "./results";
import { cityAgenda } from "./schedule";
import { CITY_NAMES, cityVoters } from "./ui";

export function tripTickets(): Ticket[] {
  const out = new Map<string, Ticket>();
  const order = (names: string[]) => trip.members.filter((m) => names.includes(m));
  for (const city of trip.cities) {
    const id = getFinalDraft(city.id);
    const draft = id ? getDraft(id) : null;
    if (!draft) continue;
    const results = computeResults(trip, city, getCards(city.id), getCityVotes(city.id));
    const ctx = makeCtx(city, cityVoters(trip, city.id), results, cityAgenda(journey, city), getCardNotes(city.id));
    const blocks = [...draft.blocks].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    for (const b of blocks) {
      const card = cardOf(ctx, b)?.card;
      if (!card?.booking?.required) continue;
      const who = goers(ctx, b);
      if (!who.length) continue;
      // Una entrada por carta: si la misma visita aparece dos veces (dos subgrupos), se juntan los que van.
      const key = `ticket:${card.id}`;
      const seen = out.get(key);
      if (seen) {
        seen.who = order([...seen.who, ...who]);
        continue;
      }
      out.set(key, {
        key,
        place: CITY_NAMES[city.id],
        title: card.name,
        icon: card.emoji,
        date: b.date,
        time: fmt(b.start),
        variant: card.variants?.find((v) => v.id === variantFor(b, null))?.label ?? null,
        who: order(who),
        hint: [card.booking.note, card.booking.hint].filter(Boolean).join(" ") || null,
        link: card.link,
      });
    }
  }
  return [...out.values()];
}
