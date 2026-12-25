"use client";

import Link from "next/link";
import { Fragment, useCallback, useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { CardInfoProvider, INFO_DOT, InfoButton, useCardInfo } from "@/components/CardInfo";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Photo } from "@/components/Photo";
import { getJSON, sendJSON, setMember, useMember, usePolling, useWide } from "@/lib/client";
import { fromRecommendation, makeCtx, stamp, type Draft, type DraftMeta } from "@/lib/draft";
import { KIND, dateLabel } from "@/lib/itineraryPdf";
import { buildAll, dayEnd, fmt, homeOf, inputsKey, leaveAt, nightBreak, nightGo, opening, toItem, travelTotal, type Itinerary, type ItineraryDay, type SavedItinerary, type Split, type Visit } from "@/lib/itinerary";
import { annotate, type CardNote, type CardNotes } from "@/lib/notes";
import type { Agenda } from "@/lib/schedule";
import { rawTravel } from "@/lib/travel";
import { shortZoneName } from "@/lib/geo";
import type { CityId, Decision, Results, Trip } from "@/lib/types";
import { CATEGORY, CITY_FLAGS, CITY_NAMES, cityVoters, cx, joinEs, minutesLabel, money } from "@/lib/ui";
import { Avatar, AvatarStack } from "@/components/Avatar";
import { DayImage, DownloadAll } from "./Downloads";
import { DraftEditor } from "./DraftEditor";
import { FinalView } from "./FinalView";
import { HowToGo } from "./HowToGo";
import { NoteLines, type NoteResult } from "./Notes";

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
      const { general, people } = buildAll(res, cityInfo, d.decisions, trip.zones[city], voters);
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
  // Las notas de cada carta: valen para todos los planes. Se comparan por contenido para no rehacer todo en cada vuelta.
  const { data: noteData, setData: setNoteData } = usePolling<{ notes: CardNotes }>(revealed ? `/api/notes?city=${city}` : null, 15000);
  const notesKey = JSON.stringify(noteData?.notes ?? {});
  const notes = useMemo<CardNotes>(() => JSON.parse(notesKey), [notesKey]);
  const saveCardNote = useCallback(
    async (card: string, text: string, base: string): Promise<NoteResult> => {
      const put = (note: CardNote | null) =>
        setNoteData((d) => {
          const next = { ...d?.notes };
          if (note) next[card] = note;
          else delete next[card];
          return { notes: next };
        });
      try {
        const res = await sendJSON<{ note: CardNote | null }>("/api/notes", "PUT", { card, text, base, by: member });
        put(res.note);
        return { ok: true };
      } catch (e) {
        const err = e as Error & { status?: number; data?: { note?: CardNote | null } };
        if (err.status !== 409) return { error: err.message };
        put(err.data?.note ?? null);
        return { clash: err.data?.note ?? null };
      }
    },
    [member, setNoteData],
  );
  const ctx = useMemo(() => (results ? makeCtx(cityInfo, voters, results, agenda, notes) : null), [results, cityInfo, voters, agenda, notes]);
  // La recomendación no se edita, pero muestra (y lleva a la imagen y al PDF) las notas de cada carta.
  const shownPlan = useMemo(() => plan && annotate(plan, notes), [plan, notes]);
  // Qué se está viendo: "rec" o un borrador, para armarlo. Queda en el link (?plan=...).
  // Si no dice nada y ya hay un definitivo, no se abre el taller: se muestra el itinerario que quedó, para leerlo.
  const [tab, setTabState] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("plan")));
  const setTab = (t: string | null) => {
    setTabState(t ?? "rec");
    const url = new URL(window.location.href);
    url.searchParams.set("plan", t ?? "rec");
    window.history.replaceState(null, "", url);
    window.scrollTo(0, 0);
  };
  const showFinal = () => {
    setTabState(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("plan");
    window.history.replaceState(null, "", url);
    window.scrollTo(0, 0);
  };
  const drafts = list?.drafts ?? [];
  const final = drafts.find((d) => d.id === list?.final) ?? null;
  const reading = tab === null && !!final; // la pantalla del itinerario definitivo
  const open = drafts.find((d) => d.id === tab) ?? null;
  // Sin nada en el link, hasta saber si hay un definitivo no se muestra el taller (para que no parpadee).
  const waiting = tab === null && (!progress || (revealed && !list));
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
    <main className={cx("mx-auto flex min-h-dvh flex-col pb-16", open && wide ? "max-w-[1800px]" : reading ? "max-w-2xl lg:max-w-6xl" : "max-w-2xl")}>
      <PhoneHeader title={`Itinerario: ${CITY_FLAGS[city]} ${CITY_NAMES[city]}`} back={reading ? "/" : `/resultados/${city}`} member={member} members={trip.members} />

      {/* Con un definitivo marcado, la barra sigue a la vista: se puede abrir cualquier otro borrador (o la recomendación)
          y, desde el borrador, marcarlo como el nuevo definitivo. */}
      {revealed && !waiting && (plans || drafts.length > 0) && (
        <nav className="no-scrollbar flex items-center gap-2 overflow-x-auto px-4 pb-3">
          {final && (
            <button
              onClick={showFinal}
              className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-bold", reading ? "bg-must text-black" : "bg-must/20 text-must")}
            >
              ★ El itinerario
            </button>
          )}
          <button onClick={() => setTab(null)} className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold", !open && !reading ? "bg-white text-black" : "bg-white/10")}>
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

      {waiting || (reading && !ctx) ? (
        <p className="mx-4 mt-6 text-sm text-muted">Abriendo el itinerario…</p>
      ) : reading && final && ctx ? (
        <FinalView key={final.id} trip={trip} ctx={ctx} meta={final} member={member} others={drafts.length - 1} onEdit={() => setTab(final.id)} onWorkshop={() => setTab(null)} />
      ) : open && ctx ? (
        <DraftEditor
          key={open.id}
          trip={trip}
          city={city}
          ctx={ctx}
          member={member}
          meta={open}
          isFinal={list?.final === open.id}
          wide={wide}
          onList={refresh}
          onOpen={setTab}
          askName={askName}
          saveCardNote={saveCardNote}
        />
      ) : (
        <>
      <section className="px-4">
        <div className="rounded-3xl border border-line bg-surface p-5">
          <h1 className="font-display text-3xl font-extrabold">🗓️ Armar el itinerario</h1>
          <p className="mt-2 text-sm text-muted">
            El general usa lo que tuvo quórum: lo marcado <b className="text-white">✅ Va</b> en la mesa o, si no la hicieron, los matches. En los ratos que quedan{" "}
            <b className="text-white">se dividen</b>: cada subgrupo hace lo suyo a la misma hora, de día y de noche. Nadie va a algo que votó que no, pero se puede sumar a algo que
            le daba igual para no quedarse sin plan. El viaje desde el departamento cuenta, y nunca se sale antes de las 8:30. Si lo de la noche tiene hora (un partido), el paseo
            termina con tiempo para llegar.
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
      {shownPlan && plans && <Plan plan={shownPlan} general={plans.general} trip={trip} city={city} currency={cityInfo.currency} />}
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

const at = (v: Visit): [number, number] => [v.r.card.lat, v.r.card.lng];
const visitsOf = (d: ItineraryDay) => [...d.entries.filter((e): e is Visit => e.kind === "visita"), ...(d.night ? [d.night] : [])];
const NEARBY = 25; // hasta cuántos minutos caminando se ofrece algo que quedó afuera

// Lo que quedó afuera y está cerca de algo de ese día: para aprovechar que ya viajaron hasta ahí.
function nearby(plan: Itinerary, d: ItineraryDay) {
  if (d.away) return [];
  return [...plan.leftovers, ...plan.mineLeftovers]
    // Que abra ese día, con la opción que más votaron (verlo de afuera no cierra; entrar puede que sí).
    .filter((l) => opening(toItem(l.r, false, l.r.topVariant), d.day.weekday) !== null && l.r.card.duration.class !== "dia")
    .flatMap((l) => {
      const near = visitsOf(d)
        .map((v) => ({ v, t: rawTravel(at(v), at({ r: l.r } as Visit)) }))
        .sort((a, b) => (a.t.walk ?? 999) - (b.t.walk ?? 999))[0];
      return near && (near.t.walk ?? 999) <= NEARBY ? [{ r: l.r, from: near.v.r.card.name, walk: near.t.walk! }] : [];
    })
    .sort((a, b) => b.r.score - a.r.score)
    .slice(0, 2);
}

function Plan({ plan, general, trip, city, currency }: { plan: Itinerary; general: Itinerary; trip: Trip; city: CityId; currency: string }) {
  const cityInfo = trip.cities.find((c) => c.id === city)!;
  const voters = cityVoters(trip, city);
  const base: [number, number] = [cityInfo.base.lat, cityInfo.base.lng];
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-4 space-y-4 px-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-white/10 px-3 py-1.5">
          {plan.source === "mesa" ? "Según la mesa" : "Según los votos"} · {plan.coreScheduled} de {plan.core} {plan.source === "mesa" ? "\"Va\"" : "matches"}
        </span>
        {plan.coreScheduled < plan.core && <span className="rounded-full bg-no/15 px-3 py-1.5 font-semibold text-no">⚠️ {plan.core - plan.coreScheduled} del grupo no entran</span>}
        {plan.extras > 0 && (
          <span className="rounded-full bg-white/10 px-3 py-1.5">
            +{plan.extras} {plan.person ? "en subgrupo" : "de \"Si da el tiempo\""}
          </span>
        )}
        <span className="rounded-full bg-white/10 px-3 py-1.5">~{money(plan.cost, currency)} por persona en entradas</span>
      </div>
      <DownloadAll plan={plan} trip={trip} city={city} />

      {plan.days.map((d, di) => {
        const leave = d.away ? null : leaveAt(d, base);
        const splits = (plan.person ? null : d.splits) ?? [];
        // En el de una persona: qué hacen los demás mientras tanto.
        const around = (plan.person && general.days[di]?.splits) || [];
        const meanwhile = (v: Visit) => around.find((s) => s.plans.some((p) => p.v.r.card.id === v.r.card.id))?.plans.filter((p) => p.v.r.card.id !== v.r.card.id) ?? [];
        const left = plan.person ? around.filter((s) => s.free.includes(plan.person!)) : [];
        const zones = [...new Set(visitsOf(d).map((v) => v.r.card.zone))].map((z) => shortZoneName(trip.zones[city][z] ?? z));
        const total = travelTotal(d, base);
        const here = plan.person ? undefined : (d.day.present?.length ?? voters.length);
        const extra = nearby(plan, d);
        // Cómo siguen después de lo último del día: pasar a descansar, ir a lo de la noche y volver.
        const home = homeOf(d.day, base);
        const lastDay = d.entries.filter((e): e is Visit => e.kind === "visita").pop();
        const lastVisit = d.night ?? lastDay;
        const stop = nightBreak(d, base);
        const nightOff = stop ?? nightGo(d, base);
        const end = dayEnd(d, base);
        // Lo que queda libre después de lo último del día (los ratos entre una cosa y otra se avisan en su lugar).
        const lastEnd = d.entries.reduce((m, e) => Math.max(m, e.end), d.start);
        const freeLeft = d.away || stop || splits.some((s) => s.end > lastEnd) ? 0 : (d.night ? (nightOff?.leaveAt ?? d.night.start) : d.end) - lastEnd;
        const beforeNight = (s: Split) => !d.night || s.start < d.night.start;
        return (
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
            {zones.length > 0 && (
              <p className="mt-2 text-xs text-muted">
                📍 <span className="text-white/90">{zones.join(" → ")}</span>
                {total > 0 ? ` · ${minutesLabel(Math.round(total / 5) * 5)} de viaje en todo el día` : ""}
              </p>
            )}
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
            {leave && (
              <li className="pb-2 text-sm">
                <div className="flex gap-3">
                  <span className="w-12 shrink-0 text-right tabular-nums">{fmt(leave.at)}</span>
                  <span className="font-semibold">🏠 Salir del departamento</span>
                </div>
                <div className="mt-1 flex gap-3">
                  <span className="w-12 shrink-0" />
                  <HowToGo t={leave.travel} from={base} to={at(d.entries[0] as Visit)} people={here} />
                </div>
              </li>
            )}
            {!leave && !d.away && d.end > d.start && (
              <li className="flex gap-3 pb-2 text-sm text-muted">
                <span className="w-12 shrink-0 text-right tabular-nums">{fmt(d.start)}</span>
                <span>{d.day.kind === "llegada" ? "🧳 Ya instalados, a pasear" : "🏠 Arranca el día"}</span>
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
              const prevVisit = d.entries.slice(0, i).reverse().find((x): x is Visit => x.kind === "visita");
              return (
                <Fragment key={e.kind === "almuerzo" ? `l${i}` : e.r.card.id}>
                  {splits.filter((s) => s.start < e.start && (i === 0 || s.start >= d.entries[i - 1].start)).map((s) => (
                    <SplitRow key={s.start} split={s} members={trip.members} />
                  ))}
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
                    <VisitRow v={e} from={i === 0 && leave ? null : prevVisit ? at(prevVisit) : base} people={here} meanwhile={meanwhile(e)} />
                  )}
                </Fragment>
              );
            })}
            {splits.filter((s) => beforeNight(s) && (!d.entries.length || s.start >= d.entries[d.entries.length - 1].start)).map((s) => (
              <SplitRow key={s.start} split={s} members={trip.members} />
            ))}
            {left.map((s) => (
              <li key={s.start} className="flex gap-3 py-2 text-sm">
                <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(s.start)}</span>
                <span className="text-muted">
                  🕊️ Acá no tenés plan propio: {s.plans.map((p) => `${joinEs(p.who)} ${p.who.length > 1 ? "van" : "va"} a ${p.v.r.card.name}`).join("; ")}. Te podés sumar igual o descansar.
                </span>
              </li>
            ))}
            {freeLeft >= 45 && d.entries.length > 0 && (
              <li className="flex gap-3 pt-2 text-sm text-muted">
                <span className="w-12 shrink-0" />
                <span>🕊️ Quedan ~{minutesLabel(Math.round(freeLeft / 15) * 15)} libres para caminar o descansar.</span>
              </li>
            )}
            {d.night && nightOff && (
              <>
                {stop && (
                  <TravelRow at={stop.backAt} title={`🏠 ${d.day.sleep ? "Al alojamiento nuevo" : "Vuelta al departamento"}, a descansar hasta la noche`}>
                    <HowToGo t={stop.back} from={lastDay ? at(lastDay) : base} to={home} people={here} />
                  </TravelRow>
                )}
                <TravelRow at={nightOff.leaveAt} title={`Salir hacia ${d.night.r.card.name}`}>
                  <HowToGo t={nightOff.go} from={stop ? home : lastDay ? at(lastDay) : base} to={at(d.night)} people={here} />
                </TravelRow>
              </>
            )}
            {d.night && (
              <li className="mt-3 flex gap-3 border-t border-line pt-3">
                <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums text-muted">{fmt(d.night.start)}</span>
                <div className="flex-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-accent">🌙 A la noche</div>
                  <VisitBody v={d.night} meanwhile={meanwhile(d.night)} />
                </div>
              </li>
            )}
            {splits.filter((s) => !beforeNight(s)).map((s) => (
              <SplitRow key={s.start} split={s} members={trip.members} />
            ))}
            {end && (
              <TravelRow at={end.at} title={`🏠 ${d.day.sleep ? `Al alojamiento nuevo (${d.day.sleep.address.split(",")[0]})` : "Vuelta al departamento"} · llegan cerca de las ${fmt(end.at + Math.max(end.back.minutes, 5))}`}>
                <HowToGo t={end.back} from={lastVisit ? at(lastVisit) : base} to={home} people={here} />
              </TravelRow>
            )}
            {extra.length > 0 && (
              <li className="mt-2 flex gap-3 border-t border-line pt-3 text-xs text-muted">
                <span className="w-12 shrink-0 text-right">📍</span>
                <span>
                  Ya que andan por ahí, si sobra tiempo:{" "}
                  {extra.map((x, k) => (
                    <Fragment key={x.r.card.id}>
                      {k > 0 ? "; " : ""}
                      <b className="text-white/90">
                        {x.r.card.emoji} {x.r.card.name}
                      </b>{" "}
                      (a {x.walk} min caminando de {x.from})
                    </Fragment>
                  ))}
                  .
                </span>
              </li>
            )}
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
        );
      })}

      <Leftovers title="😕 Del grupo, no entraron" items={plan.leftovers} />
      {plan.person && <Leftovers title={`🙋 Lo de ${plan.person} que no entró`} items={plan.mineLeftovers} />}

      <p className="px-2 text-center text-xs text-muted">
        Los traslados se calculan con las estaciones y líneas de la ciudad: caminar hasta la estación, esperar, viajar y combinar. {city === "londres"
          ? "Comparados con el planificador oficial de Londres le erran unos 3 minutos en promedio, aunque alguno puede errarle por más"
          : "Los tiempos se ajustaron con el planificador oficial de Londres; acá no están comparados"}
        : antes de salir, miren el link a Google Maps. Atardecer a las {cityInfo.sunset}. Confirmen horarios y reservas antes de ir.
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

// Un momento de moverse: a qué hora salir, para dónde y cómo.
function TravelRow({ at, title, children }: { at: number; title: string; children: ReactNode }) {
  return (
    <li className="mt-3 flex gap-3 border-t border-line pt-3 text-sm">
      <span className="w-12 shrink-0 text-right tabular-nums">{fmt(at)}</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        {children}
      </div>
    </li>
  );
}

// Un rato en que el grupo se separa: los planes que van a la vez, con los que van a cada uno.
function SplitRow({ split, members }: { split: Split; members: string[] }) {
  const night = split.plans.every((p) => p.night);
  return (
    <li className="flex gap-3 py-2">
      <span className="w-12 shrink-0 pt-2.5 text-right text-sm tabular-nums">{fmt(split.start)}</span>
      <div className="min-w-0 flex-1 rounded-2xl border border-dashed border-[#f59e0b]/60 bg-[#f59e0b]/5 p-3">
        <div className="text-xs font-bold uppercase tracking-wider text-[#f59e0b]">
          {night ? "🌙 " : ""}🔀 {split.plans.length > 1 ? `Se dividen en ${split.plans.length}` : `Van ${split.plans[0].who.length} de ${split.plans[0].who.length + split.free.length}`} · hasta las {fmt(split.end)}
        </div>
        <ul className="mt-2 space-y-2">
          {split.plans.map((p) => (
            <li key={p.v.r.card.id} className="flex items-center gap-2 text-sm">
              <AvatarStack names={p.who} members={members} />
              <span className="min-w-0 flex-1">
                <b>
                  {p.v.r.card.emoji} {p.v.r.card.name}
                </b>
                <span className="block text-xs text-muted">
                  {fmt(p.v.start)} a {fmt(p.v.end)} · {joinEs(p.who)}
                </span>
                <NoteLines notes={p.v.notes} className="mt-0.5" />
              </span>
            </li>
          ))}
        </ul>
        {split.free.length > 0 && (
          <p className="mt-2 text-xs text-muted">
            🕊️ {joinEs(split.free)} sin plan propio: {split.free.length > 1 ? "se pueden sumar" : "se puede sumar"} igual o descansar.
          </p>
        )}
      </div>
    </li>
  );
}

function VisitRow({ v, from, people, meanwhile }: { v: Visit; from: [number, number] | null; people?: number; meanwhile: Split["plans"] }) {
  return (
    <>
      {v.travel && from && (
        <li className="flex gap-3 py-1">
          <span className="w-12 shrink-0" />
          <HowToGo t={v.travel} from={from} to={at(v)} people={people} />
        </li>
      )}
      <li className="flex gap-3 py-2">
        <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums">{fmt(v.start)}</span>
        <div className="min-w-0 flex-1">
          <VisitBody v={v} meanwhile={meanwhile} />
        </div>
      </li>
    </>
  );
}

function VisitBody({ v, meanwhile = [] }: { v: Visit; meanwhile?: Split["plans"] }) {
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
            🔀 {v.personal.length ? `Se dividen: vas con ${joinEs(v.personal)}` : "Se dividen: vas por tu cuenta"}
            {v.joined ? " (no lo votaste, pero así no te quedás sin plan)" : ""}
          </div>
        )}
        {v.personal && meanwhile.length > 0 && (
          <div className="mt-0.5 text-xs text-muted">Mientras tanto: {meanwhile.map((p) => `${joinEs(p.who)} ${p.who.length > 1 ? "van" : "va"} a ${p.v.r.card.name}`).join("; ")}.</div>
        )}
        <NoteLines notes={v.notes} />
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
