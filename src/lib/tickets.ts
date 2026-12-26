// Las entradas y turnos que hay que sacar, según el itinerario definitivo de cada ciudad: lo mismo que la lista
// "Para reservar" del itinerario, con quiénes van a cada una. Solo corre en el servidor (lee la base).
import { journey, trip } from "./data";
import { getCardNotes, getCards, getCityVotes, getDraft, getFinalDraft, getTicketChoices } from "./db";
import { cardOf, goers, makeCtx, variantFor } from "./draft";
import { fmt } from "./itinerary";
import { ticketKey, type Ticket, type TicketOption } from "./papeles";
import { computeResults } from "./results";
import { cityAgenda } from "./schedule";
import { CITY_NAMES, cityVoters } from "./ui";

// Lleva comprobante lo que la carta pide reservar, salvo que el grupo haya marcado otra cosa desde Papeles.
// options: el resto de las paradas del itinerario, para poder marcar que también llevan (una por carta y ciudad).
export function tripTicketPlan(): { tickets: Ticket[]; options: TicketOption[] } {
  const out: Ticket[] = [];
  const options: TicketOption[] = [];
  const choices = getTicketChoices();
  const order = (names: string[]) => trip.members.filter((m) => names.includes(m));
  for (const city of trip.cities) {
    const id = getFinalDraft(city.id);
    const draft = id ? getDraft(id) : null;
    if (!draft) continue;
    const results = computeResults(trip, city, getCards(city.id), getCityVotes(city.id));
    const ctx = makeCtx(city, cityVoters(trip, city.id), results, cityAgenda(journey, city), getCardNotes(city.id));
    const byCard = new Map<string, Ticket[]>();
    const blocks = [...draft.blocks].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    for (const b of blocks) {
      const card = cardOf(ctx, b)?.card;
      if (!card) continue;
      const who = goers(ctx, b);
      if (!who.length) continue;
      if (!(choices[card.id] ?? !!card.booking?.required)) {
        if (!options.some((o) => o.card === card.id && o.place === CITY_NAMES[city.id]))
          options.push({
            card: card.id,
            place: CITY_NAMES[city.id],
            title: card.name,
            icon: card.emoji,
            date: b.date,
            time: fmt(b.start),
            who: order(who),
            off: !!card.booking?.required,
          });
        continue;
      }
      // Una entrada por carta, día y hora: si dos subgrupos van a la vez se juntan; si van en días distintos, cada uno ve la suya.
      const same = byCard.get(card.id) ?? [];
      const seen = same.find((t) => t.date === b.date && t.time === fmt(b.start));
      if (seen) {
        seen.who = order([...seen.who, ...who]);
        continue;
      }
      const ticket: Ticket = {
        key: ticketKey(card.id),
        place: CITY_NAMES[city.id],
        title: card.name,
        icon: card.emoji,
        date: b.date,
        time: fmt(b.start),
        variant: card.variants?.find((v) => v.id === variantFor(b, null))?.label ?? null,
        who: order(who),
        hint: [card.booking?.note, card.booking?.hint].filter(Boolean).join(" ") || null,
        link: card.link,
      };
      byCard.set(card.id, [...same, ticket]);
      out.push(ticket);
    }
    for (const [id, list] of byCard) if (list.length > 1) for (const t of list) t.key = ticketKey(id, `${t.date} ${t.time}`);
  }
  return { tickets: out, options };
}

export const tripTickets = () => tripTicketPlan().tickets;
