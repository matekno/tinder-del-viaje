"use client";

import Link from "next/link";
import { Fragment, useCallback, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { CardInfoProvider, INFO_DOT, InfoButton, useCardInfo } from "@/components/CardInfo";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Photo } from "@/components/Photo";
import { getJSON, sendJSON, setMember, useMember, usePolling, useWide } from "@/lib/client";
import { fromRecommendation, makeCtx, stamp, type Draft, type DraftMeta } from "@/lib/draft";
import { KIND, dateLabel } from "@/lib/itineraryPdf";
import { buildItinerary, dayEnd, fmt, inputsKey, nightBreak, nightGo, personalizeAll, type Itinerary, type SavedItinerary, type Travel, type Visit } from "@/lib/itinerary";
import type { Agenda } from "@/lib/schedule";
import type { CityId, Decision, Results, Trip } from "@/lib/types";
import { CATEGORY, CITY_FLAGS, CITY_NAMES, cityVoters, cx, joinEs, minutesLabel, money } from "@/lib/ui";
import { Avatar } from "@/components/Avatar";
import { DayImage, DownloadAll } from "./Downloads";
import { DraftEditor } from "./DraftEditor";

const MODE: Record<Travel["mode"], string> = { caminando: "🚶", transporte: "🚇", tren: "🚆" };
const how = (t: Travel, minutes = t.minutes) => `${MODE[t.mode]} ${minutes} min ${t.mode === "caminando" ? "caminando" : t.mode === "tren" ? "en tren" : "en transporte"}`;

// A qué hora salir para estar en la primera parada a la hora de inicio del día.
function leaveAt(d: Itinerary["days"][number]) {
  const first = d.entries[0];
  return first && first.kind === "visita" && first.travel ? first.start - first.travel.minutes : d.start;
}

function savedLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const time = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `hoy a las ${time}`;
  return `el ${d.toLocaleDateString("es-AR", { day: "numeric", month: "short" })} a las ${time}`;
}

type DraftList = { drafts: DraftMeta[]; final: string | null };

export function ItineraryView({ trip, city, agenda }: { trip: Trip; city: CityId; agenda: Agenda }) {
  const member = useMember();
  const cityInfo = trip.cities.find((c) => c.id === city)!;
  const voters = cityVoters(trip, city);
  const { data: progress } = usePolling<Progress>("/api/progress", 8000);
  const revealed = !!progress?.revealed[city];
  const { data: results } = usePolling<Results>(revealed ? `/api/results?city=${city}` : null, 0);
  const { data: dec } = usePolling<{ decisions: Record<string, Decision> }>(revealed ? `/api/decisions?city=${city}` : null, 15000);
  // El último itinerario que generó alguien del grupo (queda guardado en el servidor).
  const { data: stored } = usePolling<{ saved: SavedItinerary | null }>(revealed ? `/api/itinerary?city=${city}` : null, 0);
  const [fresh, setFresh] = useState<SavedItinerary | null>(null);
  const plans = fresh ?? stored?.saved ?? null;
  // La pestaña elegida queda en el link (?quien=Rapo): sobrevive a recargar, volver a generar o compartir el link.
  const [picked, setPicked] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const q = new URLSearchParams(window.location.search).get("quien");
    return q && (q === "general" || voters.includes(q)) ? q : null;
  });
  const setWho = (m: string | null) => {
    setPicked(m);
    const url = new URL(window.location.href);
    if (m) url.searchParams.set("quien", m);
    else url.searchParams.delete("quien");
    window.history.replaceState(null, "", url);
  };
  const who = picked ?? (member && voters.includes(member) ? member : "general");
  const stale = !!plans && !!results && !!dec && inputsKey(results, dec.decisions, cityInfo) !== plans.inputs;
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const total = progress?.total[city] ?? 0;
  const missing = progress ? voters.filter((m) => (progress.members[m]?.[city] ?? 0) < total) : voters;
  const allVoted = !!progress && total > 0 && missing.length === 0;

  // Siempre con la mesa recién bajada, por si alguien la cambió en la tele.
  async function generate(): Promise<SavedItinerary | null> {
    if (!results) return null;
    setBusy(true);
    setGenError(null);
    try {
      const [res, d] = await Promise.all([
        getJSON<Results>(`/api/results?city=${city}`),
        getJSON<{ decisions: Record<string, Decision> }>(`/api/decisions?city=${city}`),
      ]);
      await new Promise((r) => setTimeout(r, 450));
      const general = buildItinerary(res, cityInfo, d.decisions, trip.zones[city]);
      const people = personalizeAll(general, res, cityInfo, d.decisions, voters);
      const saved: SavedItinerary = { generatedAt: new Date().toISOString(), by: member ?? null, inputs: inputsKey(res, d.decisions, cityInfo), general, people };
      setFresh(saved);
      // Se guarda para todo el grupo; si falla, igual se ve en este celu.
      await sendJSON("/api/itinerary", "POST", { city, data: saved }).catch(() => setGenError("Se armó, pero no se pudo guardar para el resto."));
      return saved;
    } catch (e) {
      setGenError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const plan = plans ? (who === "general" ? plans.general : (plans.people[who] ?? plans.general)) : null;

  // Los borradores: copias de la recomendación que se editan a mano. La recomendación no se toca nunca.
  const wide = useWide();
  const { data: list, setData: setList } = usePolling<DraftList>(revealed ? `/api/drafts?city=${city}` : null, 10000);
  const refresh = useCallback(() => void getJSON<DraftList>(`/api/drafts?city=${city}`).then(setList).catch(() => {}), [city, setList]);
  const ctx = useMemo(() => (results ? makeCtx(cityInfo, voters, results, agenda) : null), [results, cityInfo, voters, agenda]);
  // Qué se está viendo: "rec" o un borrador. Queda en el link (?plan=...); si no dice nada, se abre el definitivo.
  const [tab, setTabState] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("plan")));
  const setTab = (t: string | null) => {
    setTabState(t ?? "rec");
    const url = new URL(window.location.href);
    url.searchParams.set("plan", t ?? "rec");
    window.history.replaceState(null, "", url);
  };
  const drafts = list?.drafts ?? [];
  const open = drafts.find((d) => d.id === (tab ?? list?.final)) ?? null;
  const [naming, setNaming] = useState<{ title: string; initial: string; done: (name: string) => void } | null>(null);
  const askName = (title: string, initial: string, done: (name: string) => void) => setNaming({ title, initial, done });
  const [draftError, setDraftError] = useState<string | null>(null);

  // Un borrador nuevo sale de la recomendación: se copia y de ahí en más es independiente.
  // Hay que saber quién sos (queda a tu nombre y sin eso no se puede editar), y si la recomendación quedó vieja
  // (cambiaron los votos o los horarios del viaje) primero se vuelve a generar, para no copiar algo que ya no cierra.
  const [asking, setAsking] = useState(false);
  const newDraft = (as: string | null | undefined = member) => {
    if (!plans || !ctx) return;
    if (!as) return setAsking(true);
    askName("Nombre del borrador", drafts.length ? `Borrador de ${as}` : "Plan del grupo", async (name) => {
      setDraftError(null);
      try {
        const base = stale ? await generate() : plans;
        if (!base) return setDraftError("No se pudo actualizar la recomendación para copiarla. Probá de nuevo.");
        const blocks = fromRecommendation(base, ctx);
        const res = await sendJSON<{ draft: Draft }>("/api/drafts", "POST", { city, name, author: as, blocks, log: stamp([], as, "creó el borrador a partir de la recomendación") });
        refresh();
        setTab(res.draft.id);
      } catch (e) {
        setDraftError((e as Error).message);
      }
    });
  };
  const blocked = !allVoted ? `Faltan votar: ${joinEs(missing)}.` : !revealed ? "Ya votaron todos. Falta revelar la ciudad en la tele (nadie ve resultados antes)." : null;

  return (
    <CardInfoProvider zones={trip.zones}>
    <main className={cx("mx-auto flex min-h-dvh flex-col pb-16", open && wide ? "max-w-[1800px]" : "max-w-2xl")}>
      <PhoneHeader title={`Itinerario: ${CITY_FLAGS[city]} ${CITY_NAMES[city]}`} back={`/resultados/${city}`} member={member} members={trip.members} />

      {revealed && (plans || drafts.length > 0) && (
        <nav className="no-scrollbar flex items-center gap-2 overflow-x-auto px-4 pb-3">
          <button onClick={() => setTab(null)} className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold", !open ? "bg-white text-black" : "bg-white/10")}>
            ✨ Recomendación
          </button>
          {drafts.map((d) => (
            <button
              key={d.id}
              onClick={() => setTab(d.id)}
              title={`${d.count} bloques · lo editó ${d.updatedBy ?? "alguien"}`}
              className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold", open?.id === d.id ? "bg-white text-black" : "bg-white/10")}
            >
              {list?.final === d.id ? "★ " : "📝 "}
              {d.name}
              {d.author ? <span className="font-normal opacity-60"> · {d.author}</span> : null}
            </button>
          ))}
          {plans && ctx && (
            <button onClick={() => newDraft()} className="shrink-0 rounded-full border border-dashed border-white/30 px-3 py-1.5 text-sm font-semibold">
              ＋ Nuevo borrador
            </button>
          )}
        </nav>
      )}
      {draftError && <p className="mx-4 mb-3 rounded-2xl bg-no/15 px-3 py-2 text-sm text-no">{draftError}</p>}
      {/* Sin saber quién sos no se puede editar: se elige acá mismo, sin volver al inicio. */}
      {member === null && revealed && (open || asking) && (
        <Who
          members={trip.members}
          title={open ? "👋 ¿Quién sos? Elegí tu nombre para poder editar" : "👋 ¿Quién sos? El borrador queda a tu nombre"}
          onPick={(m) => {
            setMember(m);
            if (asking) newDraft(m);
            setAsking(false);
          }}
        />
      )}

      {open && ctx ? (
        <DraftEditor key={open.id} trip={trip} city={city} ctx={ctx} member={member} meta={open} isFinal={list?.final === open.id} wide={wide} onList={refresh} onOpen={setTab} askName={askName} />
      ) : (
        <>
      <section className="px-4">
        <div className="rounded-3xl border border-line bg-surface p-5">
          <h1 className="font-display text-3xl font-extrabold">🗓️ Armar el itinerario</h1>
          <p className="mt-2 text-sm text-muted">
            El general usa lo que tuvo quórum: lo marcado <b className="text-white">✅ Va</b> en la mesa o, si no la hicieron, los matches. Después cada uno tiene el
            suyo: el general más lo que votó y no llegó al quórum, metido en los huecos y coordinado con los que también lo votaron. Los días salen del viaje real:
            arranca cuando llegan, corta antes de cada traslado y cuenta solo a los que están ese día. Respeta horarios y días de apertura, y pasea de 9 a 19 con una
            hora para almorzar todos los días (también el de llegada). Entre una cosa y la siguiente deja el viaje, o al menos 10 minutos. Lo que votaron todos va un
            día en que están todos, y el walking tour, lo antes posible y a la mañana. Si lo de la noche tiene hora (un partido), el paseo de ese día termina con
            tiempo para llegar.
          </p>
          {blocked && <p className="mt-3 rounded-2xl bg-white/5 px-3 py-2 text-sm">⏳ {blocked}</p>}
          {plans && (
            <p className="mt-3 text-sm text-muted">
              ✅ Generado {savedLabel(plans.generatedAt)}
              {plans.by ? ` por ${plans.by}` : ""}. Lo ven todos.
            </p>
          )}
          {stale && (
            <p className="mt-2 rounded-2xl bg-must/15 px-3 py-2 text-sm text-must">
              ⚠️ Cambiaron los votos, la mesa, los horarios del viaje o la forma de armarlo desde que se generó. Volvé a generarlo para actualizarlo.
            </p>
          )}
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => void generate()}
            disabled={!!blocked || !results || busy}
            className="mt-4 w-full rounded-2xl bg-accent py-4 font-display text-xl font-extrabold disabled:opacity-50"
          >
            {busy ? "Armando…" : plans ? "🔄 Volver a generar" : "✨ Generar itinerario"}
          </motion.button>
          {genError && <p className="mt-2 text-sm text-no">{genError}</p>}
        </div>
      </section>

      {plans && ctx && (
        <section className="mt-4 px-4">
          <div className="rounded-3xl border border-dashed border-white/25 p-4">
            <h2 className="font-display text-xl font-extrabold">✏️ ¿Quieren ajustarlo a mano?</h2>
            <p className="mt-1 text-sm text-muted">
              Esto es una recomendación para arrancar: se puede volver a generar y nunca se edita. Para mover cosas, cambiar duraciones o el almuerzo, creen un borrador: es una copia
              con nombre que se edita entre todos, se puede duplicar para probar otra versión, y uno queda marcado como el definitivo.
            </p>
            {stale && <p className="mt-2 text-sm text-must">⚠️ Esta recomendación quedó vieja: al crear el borrador se vuelve a generar primero, así sale con los horarios de hoy.</p>}
            <button onClick={() => newDraft()} disabled={busy} className="mt-3 w-full rounded-2xl bg-white py-3 font-bold text-black disabled:opacity-50">
              {busy ? "Armando…" : stale ? "＋ Actualizar la recomendación y crear un borrador" : "＋ Crear un borrador a partir de esta recomendación"}
            </button>
          </div>
        </section>
      )}
      {plans && (
        <div className="no-scrollbar sticky top-0 z-20 mt-4 flex gap-2 overflow-x-auto bg-bg px-4 py-2">
          {["general", ...voters].map((m) => (
            <button
              key={m}
              onClick={() => setWho(m)}
              className={cx("flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold", who === m ? "bg-white text-black" : "bg-white/10")}
            >
              {m === "general" ? "👥 General" : (
                <>
                  <Avatar name={m} members={trip.members} size="sm" /> {m}
                  {(plans.people[m]?.extras ?? 0) > 0 && <span className="opacity-60">+{plans.people[m].extras}</span>}
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {plan && <Plan plan={plan} trip={trip} city={city} currency={cityInfo.currency} />}
        </>
      )}

      {naming && <NameDialog {...naming} onClose={() => setNaming(null)} />}
    </main>
    </CardInfoProvider>
  );
}

// Elegir quién sos sin salir de la pantalla (lo mismo que en el inicio).
function Who({ members, title, onPick }: { members: string[]; title: string; onPick: (m: string) => void }) {
  return (
    <section className="mx-4 mb-3 rounded-3xl border border-accent bg-accent/10 p-4">
      <h2 className="font-display text-xl font-extrabold">{title}</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {members.map((m) => (
          <button key={m} type="button" onClick={() => onPick(m)} className="flex items-center gap-2 rounded-full bg-white/10 py-1 pl-1 pr-3 text-sm font-bold hover:bg-white/20">
            <Avatar name={m} members={members} size="sm" /> {m}
          </button>
        ))}
      </div>
    </section>
  );
}

// Pide un nombre (para un borrador nuevo, una copia o para cambiarlo).
function NameDialog({ title, initial, done, onClose }: { title: string; initial: string; done: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <form
        className="w-full max-w-sm rounded-3xl border border-line bg-surface p-5"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onClose();
          done(name.trim());
        }}
      >
        <h3 className="font-display text-xl font-extrabold">{title}</h3>
        <input
          autoFocus
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          className="mt-3 w-full rounded-xl border border-line bg-bg px-3 py-2.5 outline-none focus:border-white/40"
        />
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-2xl bg-white/10 py-2.5 font-semibold">
            Cancelar
          </button>
          <button type="submit" disabled={!name.trim()} className="flex-1 rounded-2xl bg-accent py-2.5 font-bold disabled:opacity-50">
            Listo
          </button>
        </div>
      </form>
    </div>
  );
}

function Plan({ plan, trip, city, currency }: { plan: Itinerary; trip: Trip; city: CityId; currency: string }) {
  const cityInfo = trip.cities.find((c) => c.id === city)!;
  const voters = cityVoters(trip, city);
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-4 space-y-4 px-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-white/10 px-3 py-1.5">
          {plan.source === "mesa" ? "Según la mesa" : "Según los votos"} · {plan.coreScheduled} de {plan.core} {plan.source === "mesa" ? "\"Va\"" : "matches"}
        </span>
        {plan.coreScheduled < plan.core && <span className="rounded-full bg-no/15 px-3 py-1.5 font-semibold text-no">⚠️ {plan.core - plan.coreScheduled} del grupo no entran</span>}
        {plan.extras > 0 && (
          <span className="rounded-full bg-white/10 px-3 py-1.5">
            +{plan.extras} {plan.person ? "tuyas sin quórum" : "de \"Si da el tiempo\""}
          </span>
        )}
        <span className="rounded-full bg-white/10 px-3 py-1.5">~{money(plan.cost, currency)} por persona en entradas</span>
      </div>
      <DownloadAll plan={plan} trip={trip} city={city} />

      {plan.days.map((d) => (
        <section key={d.day.date} className="overflow-hidden rounded-3xl border border-line bg-surface">
          <header className="border-b border-line p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-2xl font-extrabold">{dateLabel(d.day.date, d.day.weekday)}</h2>
              <span className="whitespace-nowrap text-sm text-muted">
                {KIND[d.day.kind] ?? d.day.kind}
                {d.end > d.start ? ` · ${fmt(d.start)} a ${fmt(d.end)}` : ""}
              </span>
            </div>
            {d.day.note && <p className="mt-1 text-xs text-muted">{d.day.note}</p>}
            {!plan.person && d.day.present && d.day.present.length > 0 && d.day.present.length < voters.length && (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                Este día están
                {d.day.present.map((m) => (
                  <Avatar key={m} name={m} members={trip.members} size="sm" />
                ))}
              </p>
            )}
          </header>
          <ol className="p-4">
            {!d.away && d.end > d.start && (
              <li className="flex gap-3 pb-2 text-sm text-muted">
                <span className="w-12 shrink-0 text-right tabular-nums">{fmt(d.day.kind === "llegada" ? d.start : leaveAt(d))}</span>
                <span>{d.day.kind === "llegada" ? "🧳 Ya instalados, a pasear" : "🏠 Salida del alojamiento"}</span>
              </li>
            )}
            {d.away && <li className="py-3 text-sm text-muted">Ese día no coincidís con el paseo del grupo: llegás después o te vas antes.</li>}
            {!d.away && d.end <= d.start && d.entries.length === 0 && <li className="py-3 text-sm text-muted">Día de viaje: no queda tiempo para pasear.</li>}
            {!d.away && d.end > d.start && d.entries.length === 0 && <li className="py-3 text-sm text-muted">Día libre: no hay nada que tenga quórum y abra este día.</li>}
            {d.entries.map((e, i) => {
              const prevEnd = i === 0 ? d.start : d.entries[i - 1].end;
              const gap = e.start - prevEnd - (e.kind === "visita" && e.travel ? e.travel.minutes : 0);
              const why =
                e.kind === "visita" && e.r.card.time_pref === "atardecer"
                  ? "esperando el atardecer"
                  : e.kind === "visita" && e.r.card.hours && fmt(e.start) === (e.r.card.hours[d.day.weekday] ?? e.r.card.hours.default)[0]
                    ? `hasta que abre ${e.r.card.name}`
                    : "para pasear o descansar";
              return (
                <Fragment key={e.kind === "almuerzo" ? `l${i}` : e.r.card.id}>
                  {e.start >= d.end && (i === 0 || d.entries[i - 1].start < d.end) && (
                    <li className="mt-2 flex gap-3 border-t border-dashed border-line pt-3 text-xs font-semibold text-muted">
                      <span className="w-12 shrink-0" />
                      <span>🌆 Después de las {fmt(d.end)}: lo que no tiene horario</span>
                    </li>
                  )}
                  {i > 0 && gap >= 20 && (
                    <li className="flex gap-3 py-1 text-xs text-muted">
                      <span className="w-12 shrink-0 text-right tabular-nums">{fmt(prevEnd)}</span>
                      <span>🕊️ {minutesLabel(gap)} libres, {why}</span>
                    </li>
                  )}
                  {e.kind === "almuerzo" ? (
                <li className="flex gap-3 py-2">
                  <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums text-muted">{fmt(e.start)}</span>
                  <div className="flex-1 rounded-2xl bg-white/5 px-3 py-2 text-sm">
                    🍽️ <b>Almuerzo</b> <span className="text-muted">· 1 h{e.near ? ` · cerca de ${e.near}` : ""}</span>
                  </div>
                </li>
                  ) : (
                    <VisitRow v={e} />
                  )}
                </Fragment>
              );
            })}
            {d.freeMinutes >= 60 && d.entries.length > 0 && (
              <li className="flex gap-3 pt-2 text-sm text-muted">
                <span className="w-12 shrink-0" />
                <span>🕊️ Quedan ~{minutesLabel(Math.round(d.freeMinutes / 30) * 30)} libres para caminar o descansar.</span>
              </li>
            )}
            {(() => {
              // Antes de lo de la noche: si hay más de dos horas se pasa por el alojamiento; si no, a qué hora salir para llegar.
              if (!d.night) return null;
              const base: [number, number] = [cityInfo.base.lat, cityInfo.base.lng];
              const b = nightBreak(d, base);
              const go = b ? { leaveAt: b.leaveAt, go: b.go } : nightGo(d, base);
              if (!go) return null;
              return (
                <>
                  {b && (
                    <li className="mt-3 flex gap-3 border-t border-line pt-3 text-sm">
                      <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(b.backAt)}</span>
                      <span>
                        🏠 <b>Vuelta al alojamiento</b> <span className="text-muted">· {how(b.back)} · descanso hasta la noche</span>
                      </span>
                    </li>
                  )}
                  <li className={cx("flex gap-3 text-sm", b ? "py-2" : "mt-3 border-t border-line pt-3")}>
                    <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(go.leaveAt)}</span>
                    <span>
                      {b && "🏠 "}
                      <b>Salida hacia {d.night.r.card.name}</b> <span className="text-muted">· {how(go.go)}</span>
                    </span>
                  </li>
                </>
              );
            })()}
            {d.night && (
              <li className="mt-3 flex gap-3 border-t border-line pt-3">
                <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums text-muted">{fmt(d.night.start)}</span>
                <div className="flex-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-accent">🌙 A la noche</div>
                  <VisitBody v={d.night} />
                </div>
              </li>
            )}
            {(() => {
              const end = dayEnd(d, [cityInfo.base.lat, cityInfo.base.lng]);
              if (!end) return null;
              const minutes = Math.max(end.back.minutes, 5);
              return (
                <li className="mt-3 flex gap-3 border-t border-line pt-3 text-sm">
                  <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(end.at)}</span>
                  <span>
                    🏠 <b>Vuelta al alojamiento</b>{" "}
                    <span className="text-muted">
                      · {how(end.back, minutes)} · se llega cerca de las {fmt(end.at + minutes)}
                    </span>
                  </span>
                </li>
              );
            })()}
          </ol>
          <DayImage
            day={d}
            title={dateLabel(d.day.date, d.day.weekday)}
            subtitle={`${cityInfo.name} · ${KIND[d.day.kind] ?? d.day.kind} · ${fmt(d.start)} a ${fmt(d.end)}`}
            base={{ lat: cityInfo.base.lat, lng: cityInfo.base.lng, label: cityInfo.base.address }}
            person={plan.person}
            tripName={trip.name}
          />
        </section>
      ))}

      <Leftovers title="😕 Del grupo, no entraron" items={plan.leftovers} />
      {plan.person && <Leftovers title={`🙋 Lo de ${plan.person} que no entró`} items={plan.mineLeftovers} />}

      <p className="px-2 text-center text-xs text-muted">
        Los traslados son estimados por distancia. Atardecer a las {cityInfo.sunset}. Confirmen horarios y reservas antes de ir.
      </p>
      <Link href={`/mapa/${city}`} className="block rounded-2xl bg-white/10 py-3 text-center font-semibold">
        🗺️ Ver todo en el mapa
      </Link>
    </motion.div>
  );
}

function Leftovers({ title, items }: { title: string; items: Itinerary["leftovers"] }) {
  if (!items.length) return null;
  return (
    <section className="rounded-3xl border border-line bg-surface p-4">
      <h2 className="font-display text-xl font-extrabold">{title}</h2>
      <ul className="mt-2 space-y-2">
        {items.map((l) => (
          <li key={l.r.card.id} className="flex items-start gap-2 text-sm">
            <span className="min-w-0 flex-1">
              <b>
                {l.r.card.emoji} {l.r.card.name}
              </b>{" "}
              <span className="text-muted">· {l.reason}</span>
            </span>
            <InfoButton card={l.r.card} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function VisitRow({ v }: { v: Visit }) {
  return (
    <>
      {v.travel && (
        <li className="flex gap-3 py-1 text-xs text-muted">
          <span className="w-12 shrink-0" />
          <span>
            {MODE[v.travel.mode]} {v.travel.minutes} min {v.travel.mode === "caminando" ? "caminando" : v.travel.mode === "tren" ? "en tren" : "en transporte"}
            {v.travel.meters > 1000 ? ` (${(v.travel.meters / 1000).toFixed(1).replace(".", ",")} km)` : ""}
          </span>
        </li>
      )}
      <li className="flex gap-3 py-2">
        <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums">{fmt(v.start)}</span>
        <div className="flex-1">
          <VisitBody v={v} />
        </div>
      </li>
    </>
  );
}

function VisitBody({ v }: { v: Visit }) {
  const openCard = useCardInfo();
  const c = v.r.card;
  const cat = CATEGORY[v.r.category];
  return (
    <div className="flex gap-3">
      <button type="button" onClick={() => openCard(c)} title="Ver foto e info" aria-label={`Ver foto e info de ${c.name}`} className="relative h-14 w-14 shrink-0 self-start">
        <Photo card={c} collage={false} emojiSize="text-2xl" className="h-full w-full overflow-hidden rounded-xl" />
        <span className={cx(INFO_DOT, "absolute -bottom-1 -right-1 h-5 w-5 bg-white text-xs text-black shadow-lg")}>i</span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="font-bold leading-tight">
          {c.emoji} {c.name}
        </div>
        <div className="mt-0.5 text-xs text-muted">
          {v.fullDay ? `Todo el día, hasta las ${fmt(v.end)} (incluye ir y volver)` : `${fmt(v.start)} a ${fmt(v.end)}`}
          {v.variantLabel ? ` · ${v.variantLabel}` : ""}
          {v.lunch ? " · se almuerza acá" : ""}
        </div>
        {v.mine && <div className="mt-1 text-xs font-semibold text-sky-300">Elegiste: {v.mine} (el grupo va por la otra opción)</div>}
        {v.personal && (
          <div className="mt-1 text-xs font-semibold text-[#f59e0b]">
            {v.personal.length ? `Sin quórum: vas con ${joinEs(v.personal)}` : "Sin quórum: solo vos (el resto sigue con el plan)"}
          </div>
        )}
        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
          <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: cat.color + "26", color: cat.color }}>
            {cat.label}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5">♥ {v.r.likes}</span>
          {c.booking?.required && <span className="rounded-full bg-must/20 px-2 py-0.5 text-must">Reservar</span>}
          {c.travel_note && v.fullDay && <span className="rounded-full bg-white/10 px-2 py-0.5">{c.travel_note}</span>}
        </div>
      </div>
    </div>
  );
}

type Progress = { total: Record<CityId, number>; members: Record<string, Record<CityId, number>>; revealed: Record<CityId, boolean> };
