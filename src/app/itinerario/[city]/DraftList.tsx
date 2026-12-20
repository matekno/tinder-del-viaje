"use client";

// El borrador en el teléfono: la lista del día con los mismos avisos que la agenda. Cada renglón se toca para cambiarlo.
import { Fragment } from "react";
import { Avatar } from "@/components/Avatar";
import { InfoButton } from "@/components/CardInfo";
import { LUNCH, SHORT_HOP, TIGHT, attends, availOf, cardOf, check, fixedFor, goers, invited, minutesFor, needsLunch, notesOf, previous, variantFor, type Block, type Ctx } from "@/lib/draft";
import { fmt } from "@/lib/itinerary";
import { KIND, dateLabel } from "@/lib/itineraryPdf";
import type { FixedItem } from "@/lib/schedule";
import { MIN_TRAVEL, MODE_ICON, routeLabel } from "@/lib/travel";
import { CATEGORY, cx, minutesLabel } from "@/lib/ui";
import { blockTitle } from "./Agenda";
import { NoteLines } from "./Notes";

type Props = {
  ctx: Ctx;
  members: string[];
  blocks: Block[];
  viewer: string | null;
  readOnly: boolean;
  onSelect: (id: string) => void;
  onAdd: (date: string) => void;
  onSwap: (date: string) => void;
};

type Row = { at: number; block?: Block; fixed?: FixedItem; fixedId?: string };

export function DraftList({ ctx, members, blocks, viewer, readOnly, onSelect, onAdd, onSwap }: Props) {
  return (
    <div className="space-y-4">
      {ctx.city.days.map((d) => {
        const a = availOf(ctx, d.date, viewer);
        const rows = [
          ...fixedFor(ctx, d.date, viewer).flatMap((f) => f.items.map((it): Row => ({ at: it.start, fixed: it, fixedId: `fix:${f.id}` }))),
          ...blocks.filter((b) => b.date === d.date && (!viewer || !b.who || b.who.includes(viewer))).map((b): Row => ({ at: b.start, block: b })),
        ].sort((x, y) => x.at - y.at || Number(!!y.fixed) - Number(!!x.fixed));
        const marks = ctx.agenda.fixed.filter((f) => f.date === d.date && !viewer && !f.main);
        return (
          <section key={d.date} className="overflow-hidden rounded-3xl border border-line bg-surface">
            <header className="border-b border-line p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-2xl font-extrabold">{dateLabel(d.date, d.weekday)}</h2>
                <span className="whitespace-nowrap text-sm text-muted">{KIND[d.kind] ?? d.kind}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                {a.away && <span className="rounded-full bg-white/10 px-2 py-0.5 text-muted">{a.why}</span>}
                {marks.map((f) => (
                  <button key={f.id} type="button" onClick={() => onSelect(`fix:${f.id}`)} className="rounded-full bg-white/10 px-2 py-0.5 text-muted">
                    {f.mark} · {fmt(f.items[0].start)}
                  </button>
                ))}
                {needsLunch(ctx, blocks, d.date, viewer) && <span className="rounded-full bg-must/15 px-2 py-0.5 font-semibold text-must">🍽️ sin almuerzo</span>}
              </div>
            </header>
            <ol className="p-3">
              {!rows.length && <li className="px-1 py-3 text-sm text-muted">Todavía no hay nada este día.</li>}
              {rows.map((row, i) => {
                if (row.fixed)
                  return (
                    <li key={`f${i}`}>
                      <button type="button" onClick={() => onSelect(row.fixedId!)} className="flex w-full gap-3 py-1.5 text-left text-sm text-muted">
                        <span className="w-12 shrink-0 text-right tabular-nums">{fmt(row.fixed.start)}</span>
                        <span className="agenda-fixed min-w-0 flex-1 truncate rounded-xl border border-line px-3 py-1.5">
                          {row.fixed.icon} {row.fixed.label} · 🔒
                        </span>
                      </button>
                    </li>
                  );
                const b = row.block!;
                const away = !!viewer && !attends(ctx, b, viewer);
                const warnings = away ? [] : check(ctx, blocks, b, viewer);
                const len = minutesFor(ctx, b, viewer);
                const r = cardOf(ctx, b);
                const v = r?.card.variants?.find((x) => x.id === variantFor(b, viewer));
                const pr = !away && b.kind === "visita" ? previous(ctx, blocks, b, viewer) : null;
                const going = goers(ctx, b);
                const bar = b.kind === "almuerzo" ? "#5f7f6b" : b.kind === "propio" ? "#4a7fb5" : r ? CATEGORY[r.category].color : "#64748B";
                const worst = warnings.some((w) => w.level === "no") ? "no" : warnings.length ? "ojo" : null;
                return (
                  <Fragment key={b.id}>
                    {pr && pr.travel.minutes > MIN_TRAVEL && (
                      <li className={cx("flex gap-3 py-0.5 text-xs", pr.travel.minutes > SHORT_HOP && pr.travel.minutes - pr.free > TIGHT ? "font-bold text-[#ff8fa3]" : "text-muted")}>
                        <span className="w-12 shrink-0" />
                        <span>
                          {MODE_ICON[pr.travel.mode]} {pr.travel.minutes} min {routeLabel(pr.travel) ? `· ${routeLabel(pr.travel)}` : pr.travel.mode === "tren" ? "en tren" : "caminando"}
                        </span>
                      </li>
                    )}
                    <li className="relative">
                      <button type="button" onClick={() => onSelect(b.id)} className={cx("flex w-full gap-3 py-1.5 text-left", away && "opacity-45")}>
                        <span className="w-12 shrink-0 pt-2 text-right text-sm tabular-nums">{fmt(b.start)}</span>
                        <span
                          className={cx("min-w-0 flex-1 rounded-xl border border-l-[3px] bg-surface-2 px-3 py-2", worst === "no" ? "border-no" : worst === "ojo" ? "border-must/70" : "border-line", b.who && "border-dashed")}
                          style={{ borderLeftColor: bar }}
                        >
                          <span className={cx("block truncate font-bold", r && "pr-9")}>{blockTitle(ctx, b)}</span>
                          <span className={cx("block truncate text-xs text-muted", r && "pr-9")}>
                            {away ? "no estás · " : ""}
                            hasta las {fmt(b.start + len)} · {minutesLabel(len)}
                            {b.kind === "almuerzo" && b.size && LUNCH[b.size].minutes === b.minutes ? ` · ${LUNCH[b.size].label.toLowerCase()}` : ""}
                            {v ? ` · ${v.label}` : ""}
                            {b.lunch ? " · se almuerza acá" : ""}
                          </span>
                          {warnings.map((w, k) => (
                            <span key={k} className={cx("mt-0.5 block text-xs font-semibold", w.level === "no" ? "text-[#ff8fa3]" : "text-must")}>
                              ⚠ {w.text}
                            </span>
                          ))}
                          <NoteLines notes={notesOf(ctx, b)} className="line-clamp-3" />
                          {(b.who || (!viewer && going.length > 0 && going.length < ctx.members.length)) && (
                            <span className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                              <span className="inline-flex -space-x-1.5">
                                {(b.who ? invited(ctx, b) : going).map((m) => (
                                  <Avatar key={m} name={m} members={members} size="sm" className="!h-5 !w-5 !text-[9px]" ring />
                                ))}
                              </span>
                              {b.who ? "subgrupo" : `van ${going.length} de ${ctx.members.length}`}
                            </span>
                          )}
                        </span>
                      </button>
                      {r && <InfoButton card={r.card} className="absolute right-2 top-3.5 h-9 w-9 text-lg" />}
                    </li>
                  </Fragment>
                );
              })}
            </ol>
            {!readOnly && (
              <div className="flex gap-2 border-t border-line p-3">
                <button type="button" onClick={() => onAdd(d.date)} className="flex-1 rounded-2xl bg-white/10 py-2.5 text-sm font-semibold">
                  ＋ Agregar a este día
                </button>
                {ctx.city.days.length > 1 && (
                  <button type="button" onClick={() => onSwap(d.date)} className="rounded-2xl bg-white/10 px-3 py-2.5 text-sm font-semibold">
                    ⇄ Intercambiar
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
