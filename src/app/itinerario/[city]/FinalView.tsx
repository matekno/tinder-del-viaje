"use client";

// El itinerario que quedó: lo que se ve al entrar cuando la ciudad ya tiene un definitivo.
// Acá no se arma nada: se mira el plan día por día, cuánto sale, qué hay que reservar, y se baja el PDF o la imagen de
// cada día. Editarlo, la recomendación y los otros borradores quedan abajo, a un toque.
import { Fragment, useEffect, useMemo, useState } from "react";
import { Avatar, AvatarStack } from "@/components/Avatar";
import { INFO_DOT, useCardInfo } from "@/components/CardInfo";
import { Photo } from "@/components/Photo";
import { getJSON } from "@/lib/client";
import { LUNCH, attends, availOf, cardOf, check, costs, endFor, fixedFor, goers, invited, minutesFor, notesOf, posOf, previous, toItinerary, variantFor, type Block, type Ctx, type Draft, type DraftMeta } from "@/lib/draft";
import { fmt } from "@/lib/itinerary";
import { KIND, dateLabel } from "@/lib/itineraryPdf";
import { effective } from "@/lib/results";
import type { FixedItem } from "@/lib/schedule";
import { MIN_TRAVEL, rawTravel } from "@/lib/travel";
import type { Trip } from "@/lib/types";
import { cx, joinEs, minutesLabel, money } from "@/lib/ui";
import { dayShort } from "./Agenda";
import { ago } from "./BlockPanel";
import { DayMap, StopList } from "./DayMap";
import { DayImage, DownloadAll } from "./Downloads";
import { HowToGo } from "./HowToGo";
import { NoteLines } from "./Notes";

type Props = {
  trip: Trip;
  ctx: Ctx;
  meta: DraftMeta; // el definitivo
  member: string | null | undefined;
  others: number; // cuántos borradores más hay
  onEdit: () => void;
  onWorkshop: () => void; // la recomendación y los otros borradores
};

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function FinalView({ trip, ctx, meta, member, others, onEdit, onWorkshop }: Props) {
  const city = ctx.city;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  // De quién es el plan que se mira (null: el del grupo). Queda en el link (?quien=Rapo), para compartirlo.
  const [viewer, setViewerState] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search).get("quien");
    return q && ctx.members.includes(q) ? q : null;
  });
  const setViewer = (m: string | null) => {
    setViewerState(m);
    const url = new URL(window.location.href);
    if (m) url.searchParams.set("quien", m);
    else url.searchParams.delete("quien");
    window.history.replaceState(null, "", url);
  };
  const [map, setMap] = useState(false);
  const [mapDate, setMapDate] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [today] = useState(todayIso);

  // Se vuelve a traer cuando alguien lo edita (sube el rev).
  useEffect(() => {
    let alive = true;
    getJSON<{ draft: Draft }>(`/api/drafts/${meta.id}`)
      .then((res) => alive && (setDraft(res.draft), setError(null)))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [meta.id, meta.rev]);

  const blocks = useMemo(() => draft?.blocks ?? [], [draft]);
  const plan = useMemo(() => toItinerary(ctx, blocks, viewer), [ctx, blocks, viewer]);
  const bill = useMemo(() => costs(ctx, blocks, viewer), [ctx, blocks, viewer]);
  const source = useMemo(() => ({ name: meta.name, final: true }), [meta.name]);
  // Lo que ve quien mira: lo suyo, o todo lo que hace alguien del grupo.
  const mine = useMemo(() => blocks.filter((b) => (viewer ? attends(ctx, b, viewer) : goers(ctx, b).length > 0)), [ctx, blocks, viewer]);
  const visits = mine.filter((b) => cardOf(ctx, b));
  const booking = visits.filter((b) => cardOf(ctx, b)!.card.booking?.required).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);

  if (error) return <p className="mx-4 mt-4 rounded-2xl bg-no/15 px-3 py-2 text-sm text-no">No se pudo abrir el itinerario: {error}</p>;
  if (!draft) return <p className="mx-4 mt-6 text-sm text-muted">Abriendo el itinerario…</p>;

  const days = city.days;
  const first = days[0];
  const last = days[days.length - 1];
  const amounts = Object.values(bill.perPerson);
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const each = low === high ? money(high, city.currency) : `${money(low, city.currency)} a ${money(high, city.currency)}`;
  const jump = (date: string) => document.getElementById(`dia-${date}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="px-4">
      <header className="rounded-3xl border border-line bg-gradient-to-br from-accent/20 via-surface to-surface p-5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-must">★ Itinerario definitivo</p>
        <h1 className="mt-1 font-display text-4xl font-extrabold leading-tight">{viewer ? `El plan de ${viewer}` : "El plan del grupo"}</h1>
        <p className="mt-1 text-sm text-muted">
          {dateLabel(first.date, first.weekday)} al {dateLabel(last.date, last.weekday).toLowerCase()} · «{meta.name}» · lo tocó {draft.updatedBy ?? "alguien"} {ago(draft.updatedAt)}
        </p>
        <div className="no-scrollbar -mx-1 mt-4 flex items-center gap-2 overflow-x-auto px-1">
          {[null, ...ctx.members].map((m) => (
            <button
              key={m ?? "grupo"}
              type="button"
              onClick={() => setViewer(m)}
              className={cx("flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold", viewer === m ? "bg-white text-black" : "bg-white/10")}
            >
              {m ? (
                <>
                  <Avatar name={m} members={trip.members} size="sm" className="!h-5 !w-5 !text-[10px]" /> {m}
                  {m === member ? " (vos)" : ""}
                </>
              ) : (
                "👥 El grupo"
              )}
            </button>
          ))}
        </div>
      </header>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        {/* El resumen y lo que se baja: arriba en el teléfono, al costado en computadora. */}
        <div className="space-y-4 lg:col-start-2 lg:row-start-1">
          <section className="grid grid-cols-2 gap-2">
            <Tile icon="🗓️" value={`${days.length} ${days.length === 1 ? "día" : "días"}`} hint={`${visits.length} ${visits.length === 1 ? "lugar" : "lugares"}`} />
            <Tile icon="🎟️" value={booking.length ? `${booking.length} para reservar` : "Nada para reservar"} hint={booking.length ? "la lista está más abajo" : "todo se saca en el momento"} onClick={booking.length ? () => jump("reservas") : undefined} />
            <button type="button" onClick={() => jump("costos")} className="col-span-2 rounded-2xl border border-line bg-surface p-4 text-left">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">💸 Cuánto sale, aproximado</div>
              <div className="mt-1 font-display text-3xl font-extrabold">
                {money(bill.total, city.currency)}
                <span className="ml-2 text-base font-semibold text-muted">{viewer ? "en entradas" : `entre ${ctx.members.length === 2 ? "los dos" : `los ${ctx.members.length}`}`}</span>
              </div>
              <div className="mt-0.5 text-sm text-muted">
                {viewer ? "Lo que pagás vos" : `${each} por persona`} · solo entradas y tours{bill.unknown ? ` · ${bill.unknown} sin precio cargado` : ""}. <span className="font-semibold text-sky-300">Ver el detalle ↓</span>
              </div>
            </button>
          </section>

          <section className="space-y-3 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-xl font-extrabold">📥 Para llevar</h2>
            <DownloadAll plan={plan} trip={trip} city={city.id} draft={source} />
            <button type="button" onClick={() => setMap((m) => !m)} className="w-full rounded-2xl bg-white/10 py-3 font-semibold">
              {map ? "☰ Volver al día por día" : "🗺️ Ver el recorrido en el mapa"}
            </button>
            <p className="text-xs text-muted">
              El PDF trae la portada y una página por día con su mapa{viewer ? `, con el plan de ${viewer}` : ", con el plan del grupo (elegí a alguien arriba para bajar el suyo)"}. La imagen de cada día, para mandar por
              WhatsApp, está al final de ese día.
            </p>
          </section>
        </div>

        {/* El día por día (o el mapa). */}
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <nav className="no-scrollbar sticky top-0 z-20 -mx-4 flex gap-2 overflow-x-auto bg-bg px-4 py-2">
            {days.map((d) => (
              <button
                key={d.date}
                type="button"
                onClick={() => (map ? setMapDate(d.date) : jump(d.date))}
                className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold capitalize", (map ? mapDate === d.date : d.date === today) ? "bg-white text-black" : "bg-white/10")}
              >
                {dayShort(ctx, d.date)}
                {d.date === today ? " · hoy" : ""}
              </button>
            ))}
            {map && (
              <button type="button" onClick={() => setMapDate(null)} className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold", mapDate === null ? "bg-white text-black" : "bg-white/10")}>
                Todos
              </button>
            )}
          </nav>
          {map ? (
            <>
              <DayMap ctx={ctx} blocks={blocks} viewer={viewer} date={mapDate} selected={selected} readOnly onDate={setMapDate} onSelect={setSelected} onAdd={() => {}} className="h-[60dvh] min-h-[340px]" />
              <StopList ctx={ctx} blocks={blocks} viewer={viewer} date={mapDate} selected={selected} onSelect={setSelected} />
            </>
          ) : (
            days.map((d, i) => (
              <FinalDay key={d.date} trip={trip} ctx={ctx} blocks={blocks} viewer={viewer} date={d.date} today={d.date === today}>
                <details className="border-t border-line">
                  <summary className="cursor-pointer p-4 text-sm font-semibold">🖼️ La imagen de este día: mapa y horarios</summary>
                  <DayImage
                    day={plan.days[i]}
                    title={dateLabel(d.date, d.weekday)}
                    subtitle={`${city.name} · ${KIND[d.kind] ?? d.kind}`}
                    base={{ lat: city.base.lat, lng: city.base.lng, label: city.base.address }}
                    person={viewer}
                    tripName={trip.name}
                  />
                </details>
              </FinalDay>
            ))
          )}
        </div>

        {/* Reservas, el detalle de la plata y cómo cambiarlo. */}
        <div className="space-y-4 lg:col-start-2 lg:row-start-2">
          {booking.length > 0 && (
            <section id="dia-reservas" className="scroll-mt-14 rounded-3xl border border-must/40 bg-must/5 p-4">
              <h2 className="font-display text-xl font-extrabold">🎟️ Para reservar</h2>
              <p className="mt-0.5 text-xs text-muted">Lo que conviene sacar antes de ir. El día y la hora son los del plan.</p>
              <ul className="mt-3 space-y-3">
                {booking.map((b) => {
                  const c = cardOf(ctx, b)!.card;
                  const v = c.variants?.find((x) => x.id === variantFor(b, viewer));
                  return (
                    <li key={b.id} className="text-sm">
                      <div className="font-bold">
                        {c.emoji} {c.name}
                      </div>
                      <div className="text-xs text-muted">
                        <span className="capitalize">{dayShort(ctx, b.date)}</span> a las {fmt(b.start)}
                        {v ? ` · ${v.label}` : ""}
                        {!viewer && b.who ? ` · ${joinEs(goers(ctx, b))}` : ""}
                      </div>
                      {(c.booking?.note || c.booking?.hint) && <div className="mt-0.5 text-xs text-white/80">{[c.booking.note, c.booking.hint].filter(Boolean).join(" ")}</div>}
                      {c.link && (
                        <a href={c.link} target="_blank" rel="noreferrer" className="mt-0.5 inline-block text-xs font-semibold text-sky-300">
                          Abrir el sitio ↗
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section id="dia-costos" className="scroll-mt-14 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-xl font-extrabold">💸 El detalle de la plata</h2>
            <p className="mt-0.5 text-xs text-muted">
              Solo entradas y tours, con el precio que tiene cargado cada carta y la opción con la que va cada uno. No cuenta comida, transporte ni compras.
            </p>
            {!bill.lines.length && <p className="mt-3 text-sm text-muted">Todo lo del plan es gratis. 🎉</p>}
            <ul className="mt-3 divide-y divide-line">
              {bill.lines.map((l) => (
                <li key={l.id} className="flex items-baseline gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <b>
                      {l.card.card.emoji} {l.card.card.name}
                    </b>
                    <span className="block text-xs text-muted">
                      <span className="capitalize">{dayShort(ctx, l.date)}</span>
                      {l.who.length > 1
                        ? ` · ${l.prices.map((x) => (x.amount > 0 ? `${x.count} × ${money(x.amount, city.currency)}` : `${x.count} gratis`)).join(" + ")}`
                        : l.label
                          ? ` · ${l.label}`
                          : ""}
                    </span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">{l.total > 0 ? money(l.total, city.currency) : "?"}</span>
                </li>
              ))}
            </ul>
            {bill.lines.length > 0 && (
              <div className="mt-2 flex items-baseline justify-between border-t border-line pt-3 font-display text-lg font-extrabold">
                <span>Total</span>
                <span className="tabular-nums">{money(bill.total, city.currency)}</span>
              </div>
            )}
            {!viewer && bill.total > 0 && (
              <ul className="mt-3 grid grid-cols-2 gap-2">
                {ctx.members.map((m) => (
                  <li key={m} className="flex items-center gap-2 rounded-xl bg-white/5 px-2.5 py-1.5 text-sm">
                    <Avatar name={m} members={trip.members} size="sm" className="!h-6 !w-6 !text-[10px]" />
                    <span className="min-w-0 flex-1 truncate">{m}</span>
                    <b className="tabular-nums">{money(bill.perPerson[m] ?? 0, city.currency)}</b>
                  </li>
                ))}
              </ul>
            )}
            {bill.unknown > 0 && <p className="mt-2 text-xs text-must">⚠ {bill.unknown === 1 ? "Hay una visita" : `Hay ${bill.unknown} visitas`} sin precio cargado: el total puede ser más.</p>}
          </section>

          <section className="rounded-3xl border border-dashed border-white/20 p-4">
            <h2 className="text-sm font-bold text-muted">¿Hay que cambiar algo?</h2>
            <div className="mt-2 grid gap-2">
              <button type="button" onClick={onEdit} className="rounded-2xl bg-white/10 py-2.5 text-sm font-semibold">
                ✏️ Editar este itinerario
              </button>
              <button type="button" onClick={onWorkshop} className="rounded-2xl py-2 text-sm font-semibold text-muted underline-offset-2 hover:underline">
                Ver la recomendación{others > 0 ? ` y ${others === 1 ? "el otro borrador" : `los otros ${others} borradores`}` : ""}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Tile({ icon, value, hint, onClick }: { icon: string; value: string; hint: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag {...(onClick ? { type: "button" as const, onClick } : {})} className="rounded-2xl border border-line bg-surface p-3 text-left">
      <div className="font-display text-lg font-extrabold leading-tight">
        {icon} {value}
      </div>
      <div className="mt-0.5 text-xs text-muted">{hint}</div>
    </Tag>
  );
}

type Row = { at: number; block?: Block; fixed?: FixedItem; back?: true };

// Un día del plan, para leer: horarios, cómo ir de una cosa a la otra, quiénes van y lo anotado.
function FinalDay({ trip, ctx, blocks, viewer, date, today, children }: { trip: Trip; ctx: Ctx; blocks: Block[]; viewer: string | null; date: string; today: boolean; children: React.ReactNode }) {
  const d = ctx.city.days.find((x) => x.date === date)!;
  const a = availOf(ctx, date, viewer);
  const day = ctx.agenda.days[date];
  const mine = blocks.filter((b) => b.date === date && (viewer ? attends(ctx, b, viewer) : goers(ctx, b).length > 0)).sort((x, y) => x.start - y.start);
  // Lo que hacen todos (o esa persona): de ahí salen la salida de la mañana y la vuelta.
  const chain = mine.filter((b) => viewer || !b.who);
  const places = chain.filter((b) => posOf(ctx, b));
  const firstPlace = places[0];
  const lastPlace = [...places].sort((x, y) => endFor(ctx, x, viewer) - endFor(ctx, y, viewer)).pop();
  const leave = firstPlace && day && a.from == null && firstPlace.start < 14 * 60 ? rawTravel(day.start, posOf(ctx, firstPlace)!) : null;
  const back = lastPlace && day && a.until == null ? rawTravel(posOf(ctx, lastPlace)!, day.home) : null;
  // Se vuelve después de lo último, aunque no tenga lugar (una cena anotada a mano).
  const backAt = chain.reduce((m, b) => Math.max(m, endFor(ctx, b, viewer)), 0);
  // En el del grupo: si después de lo último de todos una parte sigue con otra cosa, la vuelta es de los demás.
  const goOn = !viewer && !!back && mine.some((b) => b.who && b.start >= backAt);
  const rows: Row[] = [
    ...fixedFor(ctx, date, viewer).flatMap((f) => f.items.map((it): Row => ({ at: it.start, fixed: it }))),
    ...mine.map((b): Row => ({ at: b.start, block: b })),
    ...(back && lastPlace ? [{ at: backAt, back: true } as Row] : []),
  ].sort((x, y) => x.at - y.at || Number(!!y.fixed) - Number(!!x.fixed) || Number(!!y.back) - Number(!!x.back));
  const here = viewer ? undefined : ctx.members.filter((m) => !availOf(ctx, date, m).away).length;
  const stops = mine.filter((b) => cardOf(ctx, b)).length;

  return (
    <section id={`dia-${date}`} className={cx("scroll-mt-14 overflow-hidden rounded-3xl border bg-surface", today ? "border-accent" : "border-line")}>
      <header className="border-b border-line p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-2xl font-extrabold">{dateLabel(d.date, d.weekday)}</h2>
          <span className="whitespace-nowrap text-sm text-muted">{today ? <b className="text-accent">Hoy · </b> : null}{KIND[d.kind] ?? d.kind}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          {a.away ? (a.why ?? "Ese día no está") : stops ? `${stops} ${stops === 1 ? "lugar" : "lugares"} · de ${fmt(mine[0].start)} a ${fmt(Math.max(...mine.map((b) => endFor(ctx, b, viewer))))}` : "Día libre"}
        </p>
      </header>
      <ol className="p-4">
        {!rows.length && <li className="py-2 text-sm text-muted">{a.away ? "Nada este día." : "No hay nada agendado: día para caminar sin plan."}</li>}
        {leave && leave.minutes >= 5 && (
          <li className="pb-2 text-sm">
            <div className="flex gap-3">
              <span className="w-12 shrink-0 text-right tabular-nums">{fmt(Math.floor((firstPlace.start - leave.minutes) / 5) * 5)}</span>
              <span className="font-semibold">🏠 Salir del alojamiento</span>
            </div>
            <div className="mt-1 flex gap-3">
              <span className="w-12 shrink-0" />
              <HowToGo t={leave} from={day.start} to={posOf(ctx, firstPlace)!} people={here} />
            </div>
          </li>
        )}
        {rows.map((row, i) => {
          if (row.fixed)
            return (
              <li key={`f${i}`} className="flex gap-3 py-1.5 text-sm text-muted">
                <span className="w-12 shrink-0 text-right tabular-nums">{fmt(row.fixed.start)}</span>
                <span className="agenda-fixed min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5">
                  {row.fixed.icon} {row.fixed.label} <span className="whitespace-nowrap text-xs">· hasta las {fmt(row.fixed.end)}</span>
                </span>
              </li>
            );
          if (row.back)
            return (
              <li key="vuelta" className="my-2 flex gap-3 border-y border-line py-3 text-sm last:mb-0 last:border-b-0 last:pb-0">
                <span className="w-12 shrink-0 text-right tabular-nums">{fmt(backAt)}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">
                    🏠 {d.sleep ? "Al alojamiento nuevo" : "Vuelta al alojamiento"}
                    {goOn ? " (los que no siguen)" : ""} · {viewer ? "llegás" : "llegan"} cerca de las {fmt(backAt + Math.max(back!.minutes, 5))}
                  </div>
                  <HowToGo t={back!} from={posOf(ctx, lastPlace!)!} to={day.home} people={goOn ? undefined : here} />
                </div>
              </li>
            );
          const b = row.block!;
          const pr = b.kind === "visita" && b !== firstPlace ? previous(ctx, blocks, b, viewer) : null;
          const from = pr ? posOf(ctx, pr.block) : null;
          return (
            <Fragment key={b.id}>
              {pr && from && pr.travel.minutes > MIN_TRAVEL && (
                <li className="flex gap-3 py-1">
                  <span className="w-12 shrink-0" />
                  <HowToGo t={pr.travel} from={from} to={posOf(ctx, b)!} people={viewer ? undefined : goers(ctx, b).length} />
                </li>
              )}
              <BlockRow trip={trip} ctx={ctx} blocks={blocks} block={b} viewer={viewer} />
            </Fragment>
          );
        })}
      </ol>
      {children}
    </section>
  );
}

function BlockRow({ trip, ctx, blocks, block: b, viewer }: { trip: Trip; ctx: Ctx; blocks: Block[]; block: Block; viewer: string | null }) {
  const open = useCardInfo();
  const len = minutesFor(ctx, b, viewer);
  const until = `${fmt(b.start)} a ${fmt(b.start + len)} · ${minutesLabel(len)}`;
  const notes = <NoteLines notes={notesOf(ctx, b)} />;
  const r = cardOf(ctx, b);
  const going = goers(ctx, b);
  const sub = !viewer && (b.who || going.length < ctx.members.length);
  const who = b.who && viewer ? invited(ctx, b).filter((m) => m !== viewer) : null;

  if (!r)
    return (
      <li className="flex gap-3 py-2">
        <span className="w-12 shrink-0 pt-2 text-right text-sm tabular-nums text-muted">{fmt(b.start)}</span>
        <div className={cx("min-w-0 flex-1 rounded-2xl px-3 py-2 text-sm", b.kind === "propio" ? "border border-[#4a7fb5]/50 bg-[#4a7fb5]/10" : "bg-white/5")}>
          {b.kind === "almuerzo" ? (
            <>
              🍽️ <b>Almuerzo</b>
            </>
          ) : b.kind === "propio" ? (
            <>
              ✏️ <b>{b.title || "Bloque propio"}</b>
            </>
          ) : (
            "❓ Una carta que ya no está en el mazo"
          )}{" "}
          <span className="text-muted">
            · {minutesLabel(len)}
            {b.kind === "almuerzo" && b.size && LUNCH[b.size].minutes === b.minutes ? ` · ${LUNCH[b.size].hint}` : ""}
          </span>
          {sub && <Going names={going} members={trip.members} label={b.who ? "van" : `van ${going.length} de ${ctx.members.length}`} />}
          {notes}
        </div>
      </li>
    );

  const c = r.card;
  const variant = variantFor(b, viewer);
  const eff = effective(c, variant);
  const price = eff.price.amount;
  const warnings = check(ctx, blocks, b, viewer);
  return (
    <li className="flex gap-3 py-2">
      <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums">{fmt(b.start)}</span>
      <div className={cx("flex min-w-0 flex-1 gap-3", b.who && "rounded-2xl border border-dashed border-[#f59e0b]/60 bg-[#f59e0b]/5 p-2.5")}>
        <button type="button" onClick={() => open(c)} title="Ver foto e info" aria-label={`Ver foto e info de ${c.name}`} className="relative h-14 w-14 shrink-0 self-start">
          <Photo card={c} collage={false} emojiSize="text-2xl" className="h-full w-full overflow-hidden rounded-xl" />
          <span className={cx(INFO_DOT, "absolute -bottom-1 -right-1 h-5 w-5 bg-white text-xs text-black shadow-lg")}>i</span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="font-bold leading-tight">
            {c.emoji} {c.name}
          </div>
          <div className="mt-0.5 text-xs text-muted">
            {until}
            {eff.label ? ` · ${eff.label}` : ""}
            {b.lunch ? " · se almuerza acá" : ""}
          </div>
          {who && <div className="mt-1 text-xs font-semibold text-[#f59e0b]">🔀 {who.length ? `Plan de subgrupo: vas con ${joinEs(who)}` : "Plan de subgrupo: vas por tu cuenta"}</div>}
          {sub && <Going names={going} members={trip.members} label={`${b.who ? "subgrupo · " : ""}van ${going.length} de ${ctx.members.length}`} />}
          {notes}
          {warnings.map((w, k) => (
            <div key={k} className={cx("mt-1 text-xs font-semibold", w.level === "no" ? "text-[#ff8fa3]" : "text-must")}>
              ⚠ {w.text}
            </div>
          ))}
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
            {price != null && <span className={cx("rounded-full px-2 py-0.5 font-semibold", price > 0 ? "bg-white/10" : "bg-si/15 text-si")}>{price > 0 ? money(price, ctx.city.currency) : "Gratis"}</span>}
            {c.booking?.required && <span className="rounded-full bg-must/20 px-2 py-0.5 font-semibold text-must">🎟️ Reservar</span>}
          </div>
        </div>
      </div>
    </li>
  );
}

function Going({ names, members, label }: { names: string[]; members: string[]; label: string }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted">
      <AvatarStack names={names} members={members} />
      <span>{label}</span>
    </span>
  );
}
