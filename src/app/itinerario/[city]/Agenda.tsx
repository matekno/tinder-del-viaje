"use client";

// La agenda del día en computadora: una columna por día, el eje de horas y cada bloque con la altura de lo que dura.
// No decide nada: dibuja los bloques donde están y, al lado, lo que se deduce (traslados, ratos libres, avisos).
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { Avatar } from "@/components/Avatar";
import { InfoButton } from "@/components/CardInfo";
import { LUNCH, SNAP, TIGHT, attends, availOf, cardOf, check, endFor, goers, invited, layout, minutesFor, needsLunch, notesOf, posOf, previous, shared, variantFor, type Block, type Ctx, SHORT_HOP } from "@/lib/draft";
import { fmt } from "@/lib/itinerary";
import { KIND } from "@/lib/itineraryPdf";
import { NOTE_ICON } from "@/lib/notes";
import type { Fixed, FixedItem } from "@/lib/schedule";
import { MIN_TRAVEL, MODE_ICON, rawTravel } from "@/lib/travel";
import type { Weekday } from "@/lib/types";
import { CATEGORY, cx, memberColor, minutesLabel } from "@/lib/ui";

const SMALL = 14; // lo mínimo que se dibuja un bloque, para poder agarrarlo
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const WD: Record<Weekday, string> = { mon: "Lun", tue: "Mar", wed: "Mié", thu: "Jue", fri: "Vie", sat: "Sáb", sun: "Dom" };

export const dayShort = (ctx: Ctx, date: string) => `${WD[ctx.weekday[date]].toLowerCase()} ${Number(date.slice(8))}`;

// Los traslados del viaje que le tocan a quien mira: los suyos, o los de la mayoría si mira el plan del grupo.
export const fixedFor = (ctx: Ctx, date: string, viewer: string | null) => ctx.agenda.fixed.filter((f) => f.date === date && (viewer ? f.who.includes(viewer) : f.main));

export function blockTitle(ctx: Ctx, b: Block) {
  if (b.kind === "almuerzo") return "🍽️ Almuerzo";
  if (b.kind === "propio") return `✏️ ${b.title || "Bloque propio"}`;
  const r = cardOf(ctx, b);
  return r ? `${r.card.emoji} ${r.card.name}` : "❓ Carta que ya no está";
}

type Props = {
  ctx: Ctx;
  members: string[]; // todo el grupo, para los colores
  blocks: Block[];
  viewer: string | null;
  readOnly: boolean;
  selected: string | null;
  dragging: string | null;
  onSelect: (id: string | null) => void;
  onGrab: (e: ReactPointerEvent, b: Block, mode: "move" | "resize" | "resize-top") => void;
  onRemove: (b: Block) => void;
  // Un hueco tocado: ahí se agrega lo próximo (un almuerzo, un bloque propio o algo del panel).
  slot: { date: string; start: number } | null;
  onSlot: (slot: { date: string; start: number } | null) => void;
  onQuick: (kind: "almuerzo" | "propio") => void;
  onSwap: (date: string) => void;
  column: (date: string) => (el: HTMLDivElement | null) => void;
};

type Item = { s: number; e: number; fixed?: boolean; block?: Block; fix?: Fixed; item?: FixedItem };

export function Agenda({ ctx, members, blocks, viewer, readOnly, selected, dragging, onSelect, onGrab, onRemove, slot, onSlot, onQuick, onSwap, column }: Props) {
  const [from, to] = ctx.axis;
  const height = to - from;
  const y = (min: number) => min - from;
  const days = ctx.city.days;

  return (
    <div className="grid w-full" style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(214px, 1fr))`, minWidth: 48 + days.length * 214 }}>
      <div className="sticky top-0 z-20 border-b border-line bg-surface" />
      {days.map((d) => {
        const mine = blocks.filter((b) => b.date === d.date);
        const bad = mine.filter((b) => check(ctx, blocks, b, viewer).some((w) => w.level === "no")).length;
        const here = ctx.members.filter((m) => !availOf(ctx, d.date, m).away && availOf(ctx, d.date, m).until == null);
        return (
          <div key={d.date} className="sticky top-0 z-20 border-b border-l border-line bg-surface px-2 py-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-base font-extrabold">
                {WD[d.weekday]} {Number(d.date.slice(8))}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-muted">· {(KIND[d.kind] ?? d.kind).toLowerCase()}</span>
              {!readOnly && days.length > 1 && (
                <button
                  type="button"
                  onClick={() => onSwap(d.date)}
                  title="Intercambiar lo de este día con lo de otro"
                  className="shrink-0 self-center rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white/80 hover:bg-white/20"
                >
                  ⇄ Intercambiar
                </button>
              )}
            </div>
            <div className="mt-0.5 flex min-h-5 flex-wrap items-center gap-1 text-[11px] text-muted">
              {here.length < ctx.members.length && (
                <span className="flex items-center gap-1">
                  <span className="inline-flex -space-x-1.5">
                    {here.map((m) => (
                      <Avatar key={m} name={m} members={members} size="sm" className="!h-4 !w-4 !text-[8px]" ring />
                    ))}
                  </span>
                  están {here.length} de {ctx.members.length}
                </span>
              )}
              {bad > 0 && <span className="rounded-full bg-no/20 px-1.5 font-bold text-[#ff8fa3]">⚠ {bad}</span>}
              {needsLunch(ctx, blocks, d.date, viewer) && <span className="rounded-full bg-must/15 px-1.5 font-semibold text-must">🍽️ sin almuerzo</span>}
            </div>
          </div>
        );
      })}

      <div className="relative" style={{ height }}>
        {Array.from({ length: height / 60 - 1 }, (_, i) => (
          <div key={i} className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-muted" style={{ top: (i + 1) * 60 }}>
            {fmt(from + (i + 1) * 60)}
          </div>
        ))}
      </div>

      {days.map((d) => {
        const date = d.date;
        const a = availOf(ctx, date, viewer);
        const day = ctx.agenda.days[date];
        const visible = blocks.filter((b) => b.date === date && (!viewer || !b.who || b.who.includes(viewer)));
        const items: Item[] = [];
        for (const f of fixedFor(ctx, date, viewer)) for (const it of f.items) if (it.end > from && it.start < to) items.push({ s: Math.max(it.start, from), e: Math.min(it.end, to), fixed: true, fix: f, item: it });
        for (const b of visible) items.push({ s: b.start, e: Math.min(to, b.start + Math.max(SMALL, minutesFor(ctx, b, viewer))), block: b });
        const placed = layout(items);
        const extras: ReactNode[] = [];
        const label = (key: string, top: number, text: string, cls: string, left = "8px") =>
          extras.push(
            <div key={key} className={cx("pointer-events-none absolute z-[5] truncate rounded px-1 text-[10px] leading-[14px]", cls)} style={{ top, left, maxWidth: "calc(100% - 12px)" }}>
              {text}
            </div>,
          );

        // Los traslados entre bloques: se calculan solos y se ven (en rojo si no alcanza el tiempo).
        for (const p of placed) {
          const b = p.block;
          if (!b || b.kind !== "visita" || (viewer && !attends(ctx, b, viewer))) continue;
          const left = `calc(8px + (100% - 10px) * ${p.col / p.cols})`;
          const pr = previous(ctx, blocks, b, viewer);
          if (pr) {
            const t = pr.travel.minutes;
            const short = t > SHORT_HOP && t - pr.free > TIGHT;
            if (t > MIN_TRAVEL) {
              const top = Math.max(b.start - t, pr.end);
              extras.push(<div key={`t${b.id}`} className={cx("pointer-events-none absolute left-0.5 z-[4] w-1 rounded", short ? "bg-no" : "bg-accent/70")} style={{ top: y(top), height: Math.max(4, b.start - top) }} />);
              if (b.start - pr.end >= 14) label(`tl${b.id}`, y(b.start) - 14, `${MODE_ICON[pr.travel.mode]} ${t} min de viaje`, short ? "bg-no/25 font-bold text-[#ff8fa3]" : "text-[#ffb8a3]", left);
            }
          } else if (!b.who && a.from == null && day && b.start < 14 * 60) {
            // Lo primero del día: a qué hora salir del alojamiento.
            const pos = posOf(ctx, b);
            const t = pos ? rawTravel(day.start, pos) : null;
            const first = !visible.some((o) => o.id !== b.id && o.kind === "visita" && o.start < b.start && shared(ctx, o, b, viewer).length > 0);
            if (t && first && t.minutes >= 5) label(`h${b.id}`, y(b.start) - 14, `🏠 salir ${fmt(b.start - t.minutes)} · ${MODE_ICON[t.mode]} ${t.minutes}′`, "text-muted", left);
          }
        }

        // Ratos libres y la vuelta al alojamiento, sobre lo que hace el grupo (o esa persona).
        const chain = visible.filter((b) => (viewer ? attends(ctx, b, viewer) : !b.who)).sort((p, q) => p.start - q.start);
        for (let i = 1; i < chain.length; i++) {
          const b = chain[i];
          const prevEnd = endFor(ctx, chain[i - 1], viewer);
          const pr = b.kind === "visita" ? previous(ctx, blocks, b, viewer) : null;
          const t = pr && pr.travel.minutes > MIN_TRAVEL ? pr.travel.minutes : 0;
          const free = b.start - prevEnd - t;
          if (free >= 30 && !placed.some((it) => it.s < b.start - t && it.e > prevEnd)) label(`f${b.id}`, y(prevEnd + free / 2) - 7, `${minutesLabel(free)} libres`, "-translate-x-1/2 text-muted/70", "50%");
        }
        const last = chain.filter((b) => b.kind === "visita").sort((p, q) => endFor(ctx, p, viewer) - endFor(ctx, q, viewer)).pop();
        const lastPos = last && posOf(ctx, last);
        if (last && lastPos && day && a.until == null) {
          const end = endFor(ctx, last, viewer);
          const t = rawTravel(lastPos, day.home);
          const min = Math.max(5, t.minutes);
          if (end + 16 < to && !placed.some((it) => it.s >= end && it.s < end + 16)) label(`back`, y(end) + 2, `🏠 vuelta · ${MODE_ICON[t.mode]} ${min}′ · llegan ${fmt(end + min)}`, "text-muted");
        }

        return (
          <div
            key={date}
            ref={column(date)}
            className="agenda-col relative border-l border-line"
            style={{ height }}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget || e.button !== 0) return;
              onSelect(null);
              // Tocar un hueco marca dónde va lo próximo que se agregue.
              const at = from + Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / SNAP) * SNAP;
              // El borde finito al lado de un bloque no es un hueco.
              const taken = visible.some((b) => b.start <= at && at < b.start + minutesFor(ctx, b, viewer));
              if (readOnly || taken || (slot && slot.date === date && Math.abs(slot.start - at) < 30)) return onSlot(null);
              onSlot({ date, start: Math.max(from, Math.min(at, to - 60)) });
            }}
          >
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/25" style={{ top: y(ctx.sunset + 30) }} />
            <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#f59e0b]/50" style={{ top: y(ctx.sunset) }}>
              <span className="absolute right-1 -top-3.5 text-[10px] text-[#f59e0b]/80">🌇 atardece {fmt(ctx.sunset)}</span>
            </div>

            {/* Cuándo no se puede: antes de llegar, después de salir para el traslado, o si ese día no está. */}
            {a.away && (
              <div className="agenda-off pointer-events-none absolute inset-0 p-2 text-[11px] text-muted">
                <span className="rounded bg-bg/80 px-1">{capital(a.why ?? "Ese día no está")}</span>
              </div>
            )}
            {!a.away && a.from != null && a.from > from && <div className="agenda-off pointer-events-none absolute inset-x-0 top-0" style={{ height: y(a.from) }} />}
            {!a.away && a.until != null && a.until < to && <div className="agenda-off pointer-events-none absolute inset-x-0 bottom-0" style={{ top: y(a.until) }} />}

            {ctx.agenda.marks
              .filter((m) => m.date === date && m.at > from && m.at < to && (!viewer || m.who.includes(viewer)))
              .map((m, i) => (
                <div key={`m${i}`} className="pointer-events-none absolute inset-x-0 border-t border-dotted border-white/25" style={{ top: y(m.at) }}>
                  <span className="absolute left-1 -top-3.5 rounded bg-bg/70 px-1 text-[10px] text-muted">{m.label}</span>
                </div>
              ))}
            {/* Los traslados de otros, como una marca: en el plan del grupo se ve a qué hora se va cada uno. */}
            {!viewer &&
              ctx.agenda.fixed
                .filter((f) => f.date === date && !f.main && f.items[0].start > from && f.items[0].start < to)
                .map((f) => (
                  <button
                    key={f.id}
                    onClick={() => onSelect(`fix:${f.id}`)}
                    className="absolute inset-x-0 z-[6] border-t-2 text-left"
                    style={{ top: y(f.items[0].start), borderColor: memberColor(f.who[0], members) }}
                  >
                    <span className="absolute right-1 top-0.5 rounded bg-bg/80 px-1 text-[10px] font-semibold" style={{ color: memberColor(f.who[0], members) }}>
                      {f.mark}
                    </span>
                  </button>
                ))}

            {slot && slot.date === date && (
              <div className="absolute inset-x-1.5 z-[8] rounded-lg border border-dashed border-accent bg-[#2b1a15] px-1.5 py-1 text-[11px] leading-tight shadow-xl" style={{ top: y(slot.start), height: 59 }}>
                <div className="font-bold text-accent">＋ {fmt(slot.start)} · ¿qué va acá?</div>
                <div className="mt-1 flex gap-1">
                  {(["almuerzo", "propio"] as const).map((k) => (
                    <button key={k} type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onQuick(k)} className="rounded-md bg-white/15 px-1.5 py-0.5 font-semibold hover:bg-white/25">
                      {k === "almuerzo" ? "🍽️ Almuerzo" : "✏️ Otra cosa"}
                    </button>
                  ))}
                </div>
                <div className="mt-0.5 truncate text-muted">o tocá algo del panel →</div>
              </div>
            )}

            {placed.map((p) => {
              const left = `calc(6px + (100% - 10px) * ${p.col / p.cols})`;
              const width = `calc((100% - 10px) / ${p.cols} - 2px)`;
              const h = p.e - p.s;
              const size = h < 26 ? "xs" : h < 44 ? "sm" : "md";
              if (p.fix && p.item) {
                const id = `fix:${p.fix.id}`;
                return (
                  <button
                    key={`${p.fix.id}${p.item.start}`}
                    onClick={() => onSelect(id)}
                    className={cx("agenda-fixed absolute overflow-hidden rounded-lg border border-line px-2 text-left text-xs leading-tight text-white/80", size === "xs" ? "py-0" : "py-1", selected === id && "z-10 ring-2 ring-white")}
                    style={{ top: y(p.s), height: h - 1, left, width }}
                  >
                    <div className="truncate font-semibold">
                      {p.item.icon} {p.item.label}
                    </div>
                    {size !== "xs" && (
                      <div className="truncate text-[11px] text-white/50">
                        {fmt(p.item.start)}–{fmt(p.item.end)} · 🔒 sale del viaje
                      </div>
                    )}
                  </button>
                );
              }
              const b = p.block!;
              const len = minutesFor(ctx, b, viewer);
              const away = !!viewer && !attends(ctx, b, viewer);
              const warnings = away ? [] : check(ctx, blocks, b, viewer);
              const worst = warnings.some((w) => w.level === "no") ? "no" : warnings.length ? "ojo" : null;
              const r = cardOf(ctx, b);
              const time = `${fmt(b.start)}–${fmt(b.start + len)}`;
              const own = viewer ? b.options?.[viewer] : undefined;
              const going = goers(ctx, b);
              const notes = notesOf(ctx, b);
              const tip = [...warnings.map((w) => `⚠ ${w.text}`), ...notes.map((n) => `${NOTE_ICON[n.scope]} ${n.text}`)].join("\n");
              let meta = `${time} · ${minutesLabel(len)}`;
              let bar = "#5f7f6b";
              if (b.kind === "almuerzo") meta = `${time} · ${b.size && LUNCH[b.size].minutes === b.minutes ? LUNCH[b.size].label.toLowerCase() : "a mano"}`;
              else if (b.kind === "propio") bar = "#4a7fb5";
              else if (r) {
                const v = r.card.variants?.find((x) => x.id === variantFor(b, viewer));
                meta = `${time}${v ? ` · ${v.label}` : ""}${own ? " · tu opción" : b.manual ? " · a mano" : ""}${b.lunch ? " · se almuerza acá" : ""}`;
                bar = CATEGORY[r.category].color;
              } else bar = "#64748B";
              return (
                <div key={b.id}>
                  <div
                    onPointerDown={(e) => onGrab(e, b, "move")}
                    title={tip || undefined}
                    className={cx(
                      "group absolute touch-none select-none overflow-hidden rounded-lg border border-l-[3px] px-1.5 text-xs leading-tight shadow-md",
                      size === "xs" ? "py-0" : "py-1",
                      b.kind === "almuerzo" ? "bg-[#1c2a22]" : b.kind === "propio" ? "bg-[#18242f]" : "bg-surface-2",
                      worst === "no" ? "border-no" : worst === "ojo" ? "border-must/70" : "border-line",
                      b.who && "border-dashed",
                      away && "opacity-40",
                      selected === b.id && "z-10 ring-2 ring-white",
                      dragging === b.id && "z-30 opacity-90 shadow-2xl ring-2 ring-accent",
                      !readOnly && "cursor-grab active:cursor-grabbing",
                    )}
                    style={{ top: y(p.s), height: Math.max(SMALL, Math.min(len, to - b.start)) - 1, left, width, borderLeftColor: bar }}
                  >
                    <div className="truncate font-bold">
                      {worst && size !== "md" ? "⚠ " : ""}
                      {blockTitle(ctx, b)}
                    </div>
                    {size !== "xs" && (
                      <div className="truncate text-[11px] text-white/60">
                        {notes.length > 0 ? `${notes.map((n) => NOTE_ICON[n.scope]).join("")} ` : ""}
                        {away ? "no estás · " : ""}
                        {meta}
                      </div>
                    )}
                    {size === "md" &&
                      warnings.slice(0, 2).map((w, i) => (
                        <div key={i} className={cx("truncate text-[11px] font-semibold", w.level === "no" ? "text-[#ff8fa3]" : "text-must")}>
                          ⚠ {w.text}
                        </div>
                      ))}
                    {size === "md" &&
                      notes.map((n) => (
                        <div key={n.scope} className="truncate text-[11px] text-sky-200">
                          {NOTE_ICON[n.scope]} {n.text.replace(/\s*\n+\s*/g, " · ")}
                        </div>
                      ))}
                    {size === "md" && (b.who || (!viewer && going.length > 0 && going.length < ctx.members.length)) && (
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-white/60">
                        <span className="inline-flex -space-x-1.5">
                          {(b.who ? invited(ctx, b) : going).map((m) => (
                            <Avatar key={m} name={m} members={members} size="sm" className="!h-4 !w-4 !text-[8px]" ring />
                          ))}
                        </span>
                        {b.who ? "subgrupo" : `van ${going.length} de ${ctx.members.length}`}
                      </div>
                    )}
                    {/* Estirar o achicar: desde abajo cambia cuánto dura; desde arriba, a qué hora empieza. */}
                    {!readOnly && !away && !viewer && h >= 40 && (
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onGrab(e, b, "resize-top");
                        }}
                        className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize hover:bg-white/25"
                      />
                    )}
                    {!readOnly && !away && (
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onGrab(e, b, "resize");
                        }}
                        className={cx("absolute inset-x-0 bottom-0 flex cursor-ns-resize items-end justify-center hover:bg-white/20", size === "xs" ? "h-1.5" : "h-2.5")}
                      >
                        <div className="mb-0.5 h-0.5 w-8 rounded bg-white/40 group-hover:bg-white/80" />
                      </div>
                    )}
                    {!readOnly && (
                      <button
                        type="button"
                        aria-label="Sacar del plan"
                        title="Sacar del plan (o la tecla Supr)"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemove(b);
                        }}
                        className={cx(
                          "absolute right-0.5 hidden items-center justify-center rounded bg-black/70 text-[10px] leading-none text-white/90 hover:bg-no hover:text-white group-hover:flex",
                          size === "xs" ? "top-0 h-3 w-4" : "top-0.5 h-[18px] w-[18px]",
                          selected === b.id && "!flex",
                        )}
                      >
                        ✕
                      </button>
                    )}
                    {r && (
                      <div className={cx("absolute hidden rounded-full bg-bg group-hover:block", size === "xs" ? "top-0" : "top-0.5", readOnly ? "right-0.5" : "right-[22px]", selected === b.id && "!block")}>
                        <InfoButton card={r.card} className={size === "xs" ? "h-3 w-4 text-[10px]" : "h-[18px] w-[18px] text-[11px]"} />
                      </div>
                    )}
                  </div>
                  {/* En el plan de una persona: si su opción es más corta, el resto es lo que sigue haciendo el grupo. */}
                  {viewer && !away && len < b.minutes && (
                    <div className="pointer-events-none absolute overflow-hidden rounded-lg border border-dashed border-line px-1.5 py-0.5 text-[10px] text-muted" style={{ top: y(b.start + len), height: b.minutes - len - 1, left, width }}>
                      el grupo sigue hasta las {fmt(b.start + b.minutes)}
                    </div>
                  )}
                </div>
              );
            })}
            {extras}
          </div>
        );
      })}
    </div>
  );
}
