// Los papeles como están ahora: el mapa de Drive más lo que marcó el grupo desde la app, y lo que hace falta según el
// viaje y los itinerarios definitivos. Solo corre en el servidor (lee la base).
import { driveMap, journey } from "./data";
import { getPaperMarks } from "./db";
import { tripItems, withMarks } from "./papeles";
import { tripTicketPlan } from "./tickets";

export function currentPapers() {
  const papeles = withMarks(driveMap, getPaperMarks());
  const { tickets, options } = tripTicketPlan();
  return { papeles, items: tripItems(journey, papeles, tickets), options };
}
