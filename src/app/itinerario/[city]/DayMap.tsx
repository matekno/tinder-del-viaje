"use client";

// El mapa del borrador: dónde queda cada cosa de un día y en qué orden se hace, o todos los días juntos.
// Lo que todavía no está en el plan se puede ver en gris y sumar al día que se está mirando.
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { InfoButton } from "@/components/CardInfo";
import type { Pin, View } from "@/components/map/LeafletMap";
import { fmt } from "@/lib/itinerary";
import { MIN_TRAVEL } from "@/lib/travel";
import { attends, cardOf, endFor, posOf, previous, unplaced, type Block, type Ctx } from "@/lib/draft";
import { cx, minutesLabel } from "@/lib/ui";
import { blockTitle, dayShort } from "./Agenda";

const LeafletMap = dynamic(() => import("@/components/map/LeafletMap").then((m) => m.LeafletMap), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-sm text-muted">Cargando el mapa…</div>,
});

const COLORS = ["#ff6b3d", "#4cc9f0", "#b5e48c", "#f78fb3", "#ffd166", "#c77dff", "#06d6a0"];
export const dayColor = (ctx: Ctx, date: string) => COLORS[Math.max(0, ctx.city.days.findIndex((d) => d.date === date)) % COLORS.length];

// Las paradas de un día, en orden: lo que tiene un lugar (un almuerzo o un bloque propio no lo tienen).
export function stopsOf(ctx: Ctx, blocks: Block[], date: string, viewer: string | null) {
  return blocks
    .filter((b) => b.date === date && posOf(ctx, b) && (!viewer || attends(ctx, b, viewer)))
    .sort((a, b) => a.start - b.start)
    .map((block, i) => ({ block, order: i + 1, pos: posOf(ctx, block)! }));
}

type Props = {
  ctx: Ctx;
  blocks: Block[];
  viewer: string | null;
  date: string | null; // null: todos los días
  selected: string | null;
  readOnly: boolean;
  onDate: (date: string | null) => void;
  onSelect: (id: string | null) => void;
  onAdd: (cardId: string, date: string) => void;
  className?: string;
};

export function DayMap({ ctx, blocks, viewer, date, selected, readOnly, onDate, onSelect, onAdd, className }: Props) {
  const [extra, setExtra] = useState(false); // mostrar lo que no está en el plan
  const [peek, setPeek] = useState<string | null>(null); // la carta en gris que se tocó
  const days = ctx.city.days;
  const base = ctx.city.base;

  const shown = useMemo(() => (date ? [date] : days.map((d) => d.date)).map((d) => ({ date: d, stops: stopsOf(ctx, blocks, d, viewer) })), [ctx, blocks, viewer, date, days]);
  const left = useMemo(() => unplaced(ctx, blocks), [ctx, blocks]);

  const pins: Pin[] = useMemo(
    () => [
      ...shown.flatMap(({ date: d, stops }) =>
        stops.map(({ block, order, pos }) => ({
          id: block.id,
          lat: pos[0],
          lng: pos[1],
          emoji: cardOf(ctx, block)?.card.emoji ?? "📍",
          ring: dayColor(ctx, d),
          badge: null,
          faded: false,
          title: `${order}. ${blockTitle(ctx, block)} · ${dayShort(ctx, d)} ${fmt(block.start)}`,
          order,
        })),
      ),
      ...(extra ? left : []).map((r) => ({ id: `card:${r.card.id}`, lat: r.card.lat, lng: r.card.lng, emoji: r.card.emoji, ring: "#5b5368", badge: null, faded: true, title: `${r.card.name} · no está en el plan` })),
    ],
    [ctx, shown, left, extra],
  );
  // El recorrido de un día: sale del alojamiento y pasa por cada parada en orden.
  const route = date && shown[0].stops.length ? ([[base.lat, base.lng], ...shown[0].stops.map((s) => s.pos)] as [number, number][]) : null;

  // El mapa se acomoda a lo del plan al cambiar de día: no con cada cambio, ni al mostrar lo que falta (puede estar lejísimos).
  const index = date ? days.findIndex((d) => d.date === date) : days.length;
  const view: View = useMemo(
    () => ({ key: index, bounds: [[base.lat, base.lng], ...shown.flatMap((x) => x.stops.map((s) => s.pos))], maxZoom: 15 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, base.lat, base.lng],
  );

  const peeked = peek ? (left.find((r) => r.card.id === peek) ?? null) : null;
  const chip = "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold shadow-lg";

  return (
    <div className={cx("plan-map relative isolate overflow-hidden rounded-3xl border border-line bg-surface", className)}>
      <LeafletMap
        base={base}
        pins={pins}
        zones={[]}
        stations={[]}
        route={route}
        selected={peek ? `card:${peek}` : selected}
        view={view}
        still
        onPin={(id) => {
          if (id.startsWith("card:")) {
            setPeek(id.slice(5));
            onSelect(null);
          } else {
            setPeek(null);
            onSelect(id);
          }
        }}
        onZone={() => {}}
        onBase={() => {}}
        onBackground={() => {
          setPeek(null);
          onSelect(null);
        }}
      />

      <div className="no-scrollbar absolute inset-x-0 top-0 z-[1000] flex gap-2 overflow-x-auto p-3">
        {days.map((d) => (
          <button key={d.date} type="button" onClick={() => (setPeek(null), onDate(d.date))} className={cx(chip, date === d.date ? "bg-white text-black" : "bg-[#18151f]/90 text-white")}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: dayColor(ctx, d.date) }} />
            <span className="capitalize">{dayShort(ctx, d.date)}</span>
          </button>
        ))}
        <button type="button" onClick={() => (setPeek(null), onDate(null))} className={cx(chip, date === null ? "bg-white text-black" : "bg-[#18151f]/90 text-white")}>
          Todos
        </button>
        {left.length > 0 && (
          <button type="button" onClick={() => (setPeek(null), setExtra(!extra))} className={cx(chip, extra ? "bg-accent text-white" : "bg-[#18151f]/90 text-white")} title="Lo que tuvo votos y no está en este borrador">
            {extra ? "✓" : "＋"} Lo que falta ({left.length})
          </button>
        )}
      </div>

      {peeked && (
        <div className="absolute inset-x-3 bottom-3 z-[1000] flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface-2 px-3 py-2 text-sm shadow-2xl">
          <span className="min-w-0 flex-1">
            <b>
              {peeked.card.emoji} {peeked.card.name}
            </b>
            <span className="text-muted"> · ♥ {peeked.likes} · no está en el plan</span>
          </span>
          <InfoButton card={peeked.card} className="h-8 w-8 text-base" />
          {!readOnly && date && (
            <button
              type="button"
              className="shrink-0 rounded-xl bg-accent px-3 py-1.5 font-bold"
              onClick={() => {
                onAdd(peeked.card.id, date);
                setPeek(null);
              }}
            >
              ＋ Sumar el {dayShort(ctx, date)}
            </button>
          )}
          {!readOnly && !date && <span className="shrink-0 text-xs text-muted">Elegí un día para sumarlo.</span>}
        </div>
      )}
    </div>
  );
}

// La lista que acompaña al mapa: las paradas de lo que se está viendo, con su número y cuánto hay de una a la otra.
export function StopList({ ctx, blocks, viewer, date, selected, onSelect }: Pick<Props, "ctx" | "blocks" | "viewer" | "date" | "selected" | "onSelect">) {
  const dates = date ? [date] : ctx.city.days.map((d) => d.date);
  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <div className="font-display text-lg font-extrabold">🗺️ {date ? `El ${dayShort(ctx, date)} en orden` : "Todos los días"}</div>
      <p className="mt-0.5 text-xs text-muted">Los números son el orden del día. Tocá una parada para verla en el mapa.</p>
      {dates.map((d) => {
        const stops = stopsOf(ctx, blocks, d, viewer);
        return (
          <div key={d} className="mt-3">
            {!date && (
              <div className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: dayColor(ctx, d) }} /> {dayShort(ctx, d)}
              </div>
            )}
            {!stops.length && <p className="text-xs text-muted">Nada con lugar este día.</p>}
            <ol className="space-y-1">
              {stops.map(({ block, order }) => {
                const pr = previous(ctx, blocks, block, viewer);
                return (
                  <li key={block.id}>
                    {pr && pr.travel.minutes > MIN_TRAVEL && <div className="py-0.5 pl-8 text-[11px] text-muted">↓ {minutesLabel(pr.travel.minutes)} de viaje</div>}
                    <button
                      type="button"
                      onClick={() => onSelect(block.id)}
                      className={cx("flex w-full items-center gap-2 rounded-xl px-1.5 py-1.5 text-left text-sm", selected === block.id ? "bg-white/15" : "hover:bg-white/5")}
                    >
                      <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1 text-[11px] font-extrabold text-[#0b0910]" style={{ background: dayColor(ctx, d) }}>
                        {order}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-semibold">{blockTitle(ctx, block)}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted">
                        {fmt(block.start)}–{fmt(endFor(ctx, block, viewer))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </div>
  );
}
