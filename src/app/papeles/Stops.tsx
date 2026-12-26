"use client";

// Las paradas del itinerario definitivo que hoy no piden comprobante. Cualquiera puede marcar que sí lo llevan (un
// registro, una entrada que se sacó aunque la carta no lo pedía) y desde ahí aparecen como las demás entradas: con
// "Ya lo subí" y como faltante hasta que alguien pegue el link. Lo que la carta pedía y se sacó se puede volver a pedir.
import { shortDate, type TicketOption } from "@/lib/papeles";
import { usePaperActions } from "./context";
import { Btn } from "./parts";

export function OtherStops({ options, member }: { options: TicketOption[]; member: string | null }) {
  const actions = usePaperActions();
  const list = member ? options.filter((o) => o.who.includes(member)) : options;
  if (!list.length || !actions) return null;
  const places = [...new Set(list.map((o) => o.place))];
  return (
    <details className="mx-4 mt-6 rounded-3xl border border-line p-4">
      <summary className="cursor-pointer font-display text-lg font-bold">¿Otra parada lleva comprobante? ({list.length})</summary>
      <p className="mt-1 text-sm text-muted">
        Lo que está en el itinerario y no pide entrada. Si alguna la sacaron igual (un registro, un turno), marcala: aparece arriba con su lugar para subirla.
      </p>
      {places.map((place) => (
        <div key={place} className="mt-3">
          <h3 className="text-sm font-bold text-muted">{place}</h3>
          <ul className="mt-1 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {list
              .filter((o) => o.place === place)
              .map((o) => (
                <li key={`${o.place}-${o.card}`} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">
                      {o.icon} {o.title}
                    </div>
                    <div className="text-xs text-muted">
                      {shortDate(o.date)} · {o.time}
                      {o.off ? " · la carta pedía reservar y se marcó que no lleva" : ""}
                    </div>
                  </div>
                  <Btn tone="plain" onClick={() => actions.need(o.card, o.off ? null : true)}>
                    {o.off ? "Volver a pedirlo" : "Lleva comprobante"}
                  </Btn>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </details>
  );
}
