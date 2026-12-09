"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Photo } from "@/components/Photo";
import { getJSON, sendJSON, useMember, usePolling } from "@/lib/client";
import { drawDayImage, type DayImageInput, type MapStyle } from "@/lib/dayImage";
import { KIND, cityPages, dateLabel, downloadBlob, readMapStyle } from "@/lib/itineraryPdf";
import { buildPdf } from "@/lib/pdf";
import {
  addVisit,
  buildItinerary,
  dayEnd,
  fmt,
  inputsKey,
  moveToDay,
  moveVisit,
  moveWithinDay,
  nightBreak,
  personalizeAll,
  removeVisit,
  setDuration,
  type Itinerary,
  type SavedItinerary,
  type Travel,
  type Visit,
} from "@/lib/itinerary";
import type { CardResult, CityId, Decision, Results, Trip } from "@/lib/types";
import { CATEGORY, CITY_FLAGS, CITY_NAMES, cityVoters, cx, joinEs, minutesLabel, money } from "@/lib/ui";
import { Avatar } from "@/components/Avatar";

const MODE: Record<Travel["mode"], string> = { caminando: "🚶", transporte: "🚇", tren: "🚆" };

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

export function ItineraryView({ trip, city }: { trip: Trip; city: CityId }) {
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
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cambio a mano: si es el general, se rehacen los de cada uno a partir de él. Se guarda solo (con un respiro).
  function applyEdit(fn: (p: Itinerary) => Itinerary) {
    if (!plans || !results || !dec) return;
    let next: SavedItinerary;
    if (who === "general") {
      const general = fn(plans.general);
      // Se rehacen los de cada uno juntos, para que los planes de subgrupo sigan coincidiendo.
      const all = personalizeAll(general, results, cityInfo, dec.decisions, voters);
      const people = Object.fromEntries(voters.map((m) => [m, { ...all[m], edited: general.edited }]));
      next = { ...plans, general, people };
    } else next = { ...plans, people: { ...plans.people, [who]: fn(plans.people[who]) } };
    next = { ...next, editedAt: new Date().toISOString(), editedBy: member ?? null };
    setFresh(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      sendJSON("/api/itinerary", "POST", { city, data: next }).catch(() => setGenError("No se pudieron guardar los cambios para el resto."));
    }, 700);
  }
  const edit: EditApi | null =
    editing && results && dec
      ? {
          days: (plans?.general.days ?? []).map((d) => dateLabel(d.day.date, d.day.weekday)),
          up: (id) => applyEdit((p) => moveWithinDay(p, cityInfo, id, -1)),
          down: (id) => applyEdit((p) => moveWithinDay(p, cityInfo, id, 1)),
          toDay: (id, day) => applyEdit((p) => moveToDay(p, cityInfo, id, day)),
          duration: (id, minutes) => applyEdit((p) => setDuration(p, cityInfo, id, minutes)),
          remove: (id) => applyEdit((p) => removeVisit(p, cityInfo, id)),
          drop: (id, day, beforeId) => applyEdit((p) => moveVisit(p, cityInfo, id, day, beforeId)),
          dragging,
          setDragging,
          over,
          setOver,
          add: (r, day, mine) =>
            applyEdit((p) =>
              addVisit(p, cityInfo, r, dec.decisions[r.card.id]?.variant ?? r.topVariant, day, mine ? r.likers.filter((m) => m !== who) : undefined),
            ),
        }
      : null;
  const stale = !!plans && !!results && !!dec && inputsKey(results, dec.decisions, cityInfo) !== plans.inputs;
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const total = progress?.total[city] ?? 0;
  const missing = progress ? voters.filter((m) => (progress.members[m]?.[city] ?? 0) < total) : voters;
  const allVoted = !!progress && total > 0 && missing.length === 0;

  // Siempre con la mesa recién bajada, por si alguien la cambió en la tele.
  async function generate() {
    if (!results) return;
    if (plans?.editedAt && !window.confirm("Se perdieron los cambios hechos a mano: se arma de nuevo desde cero. ¿Seguro?")) return;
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
    } catch (e) {
      setGenError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const plan = plans ? (who === "general" ? plans.general : (plans.people[who] ?? plans.general)) : null;
  const blocked = !allVoted ? `Faltan votar: ${joinEs(missing)}.` : !revealed ? "Ya votaron todos. Falta revelar la ciudad en la tele (nadie ve resultados antes)." : null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col pb-16">
      <PhoneHeader title={`Itinerario: ${CITY_FLAGS[city]} ${CITY_NAMES[city]}`} back={`/resultados/${city}`} member={member} members={trip.members} />

      <section className="px-4">
        <div className="rounded-3xl border border-line bg-surface p-5">
          <h1 className="font-display text-3xl font-extrabold">🗓️ Armar el itinerario</h1>
          <p className="mt-2 text-sm text-muted">
            El general usa lo que tuvo quórum: lo marcado <b className="text-white">✅ Va</b> en la mesa o, si no la hicieron, los matches. Después cada uno tiene el
            suyo: el general más lo que votó y no llegó al quórum, metido en los huecos y coordinado con los que también lo votaron. Los días salen del viaje real:
            arranca cuando llegan, corta antes de cada traslado y cuenta solo a los que están ese día. Respeta horarios, días de apertura y distancias, y pasea de 9 a
            19 con una hora para almorzar.
          </p>
          {blocked && <p className="mt-3 rounded-2xl bg-white/5 px-3 py-2 text-sm">⏳ {blocked}</p>}
          {plans && (
            <p className="mt-3 text-sm text-muted">
              ✅ Generado {savedLabel(plans.generatedAt)}
              {plans.by ? ` por ${plans.by}` : ""}
              {plans.editedAt ? ` · ✏️ editado ${savedLabel(plans.editedAt)}${plans.editedBy ? ` por ${plans.editedBy}` : ""}` : ""} · Lo ven todos.
            </p>
          )}
          {stale && (
            <p className="mt-2 rounded-2xl bg-must/15 px-3 py-2 text-sm text-must">
              ⚠️ Cambiaron los votos, la mesa o los horarios del viaje desde que se generó. Volvé a generarlo para actualizarlo.
            </p>
          )}
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={generate}
            disabled={!!blocked || !results || busy}
            className="mt-4 w-full rounded-2xl bg-accent py-4 font-display text-xl font-extrabold disabled:opacity-50"
          >
            {busy ? "Armando…" : plans ? "🔄 Volver a generar" : "✨ Generar itinerario"}
          </motion.button>
          {genError && <p className="mt-2 text-sm text-no">{genError}</p>}
        </div>
      </section>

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
      {plan && (
        <div className="mt-3 px-4">
          <button
            onClick={() => setEditing((x) => !x)}
            className={cx("w-full rounded-2xl py-3 font-bold", editing ? "bg-si text-black" : "bg-white/10")}
          >
            {editing ? "✅ Listo, dejar de editar" : `✏️ Editar ${who === "general" ? "el itinerario del grupo" : `el itinerario de ${who}`}`}
          </button>
          {editing && (
            <p className="mt-2 text-center text-xs text-muted">
              {who === "general"
                ? "Lo que cambies acá se aplica al grupo y rehace el itinerario de cada uno."
                : `Cambia solo el de ${who}. Si después se edita el del grupo, se rehace.`}{" "}
              Podés arrastrar cada parada con el mouse a otro lugar o a otro día. Los horarios se recalculan solos y avisan si algo no cierra.
            </p>
          )}
        </div>
      )}
      {plan && <Plan plan={plan} trip={trip} city={city} currency={cityInfo.currency} edit={edit} />}
    </main>
  );
}

type EditApi = {
  days: string[];
  up: (id: string) => void;
  down: (id: string) => void;
  toDay: (id: string, day: number) => void;
  duration: (id: string, minutes: number) => void;
  remove: (id: string) => void;
  add: (r: CardResult, day: number, mine: boolean) => void;
  // Arrastrar y soltar con el mouse
  drop: (id: string, day: number, beforeId: string | null) => void;
  dragging: string | null;
  setDragging: (id: string | null) => void;
  over: string | null;
  setOver: (key: string | null) => void;
};

function Plan({ plan, trip, city, currency, edit }: { plan: Itinerary; trip: Trip; city: CityId; currency: string; edit: EditApi | null }) {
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

      {plan.days.map((d, di) => (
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
                    <VisitRow
                      v={e}
                      edit={edit}
                      day={di}
                      nextId={(d.entries.slice(i + 1).find((x): x is Visit => x.kind === "visita")?.r.card.id) ?? null}
                    />
                  )}
                </Fragment>
              );
            })}
            {edit?.dragging && (
              <li
                className={cx(
                  "mt-2 rounded-2xl border-2 border-dashed px-3 py-3 text-center text-sm font-semibold",
                  edit.over === `fin:${di}` ? "border-accent bg-accent/10 text-accent" : "border-line text-muted",
                )}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (edit.over !== `fin:${di}`) edit.setOver(`fin:${di}`);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  edit.drop(edit.dragging!, di, null);
                  edit.setDragging(null);
                  edit.setOver(null);
                }}
              >
                Soltá acá para dejarlo al final del {dateLabel(d.day.date, d.day.weekday)}
              </li>
            )}
            {d.freeMinutes >= 60 && d.entries.length > 0 && (
              <li className="flex gap-3 pt-2 text-sm text-muted">
                <span className="w-12 shrink-0" />
                <span>🕊️ Quedan ~{minutesLabel(Math.round(d.freeMinutes / 30) * 30)} libres para caminar o descansar.</span>
              </li>
            )}
            {(() => {
              const b = nightBreak(d, [cityInfo.base.lat, cityInfo.base.lng]);
              if (!b || !d.night) return null;
              const how = (t: Travel) => `${MODE[t.mode]} ${t.minutes} min ${t.mode === "caminando" ? "caminando" : t.mode === "tren" ? "en tren" : "en transporte"}`;
              return (
                <>
                  <li className="mt-3 flex gap-3 border-t border-line pt-3 text-sm">
                    <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(b.backAt)}</span>
                    <span>
                      🏠 <b>Vuelta al alojamiento</b> <span className="text-muted">· {how(b.back)} · descanso hasta la noche</span>
                    </span>
                  </li>
                  <li className="flex gap-3 py-2 text-sm">
                    <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(b.leaveAt)}</span>
                    <span>
                      🏠 <b>Salida hacia {d.night.r.card.name}</b> <span className="text-muted">· {how(b.go)}</span>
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
                  {edit && <EditControls v={d.night} edit={edit} day={di} night />}
                </div>
              </li>
            )}
            {(() => {
              const end = dayEnd(d, [cityInfo.base.lat, cityInfo.base.lng]);
              if (!end) return null;
              const t = end.back;
              return (
                <li className="mt-3 flex gap-3 border-t border-line pt-3 text-sm">
                  <span className="w-12 shrink-0 text-right tabular-nums text-muted">{fmt(end.at)}</span>
                  <span>
                    🏠 <b>Vuelta al alojamiento</b>{" "}
                    <span className="text-muted">
                      · {MODE[t.mode]} {Math.max(t.minutes, 5)} min {t.mode === "caminando" ? "caminando" : t.mode === "tren" ? "en tren" : "en transporte"} · llegás
                      cerca de las {fmt(end.at + Math.max(t.minutes, 5))}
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

      <Leftovers title="😕 Del grupo, no entraron" items={plan.leftovers} edit={edit} />
      {plan.person && <Leftovers title={`🙋 Lo de ${plan.person} que no entró`} items={plan.mineLeftovers} edit={edit} mine />}

      <p className="px-2 text-center text-xs text-muted">
        Los traslados son estimados por distancia. Atardecer a las {cityInfo.sunset}. Confirmen horarios y reservas antes de ir.
      </p>
      <Link href={`/mapa/${city}`} className="block rounded-2xl bg-white/10 py-3 text-center font-semibold">
        🗺️ Ver todo en el mapa
      </Link>
    </motion.div>
  );
}

// La imagen del día (JPG): mapa con el recorrido y la lista. Se ve en la app o se descarga directo.
function DayImage(props: DayImageInput) {
  const [style, setStyle] = useState<MapStyle>(() => {
    try {
      return (localStorage.getItem("viaje:estilo-mapa") as MapStyle) || "oscuro";
    } catch {
      return "oscuro";
    }
  });
  const [img, setImg] = useState<{ key: string; url: string; blob: Blob } | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<"ver" | "bajar" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = JSON.stringify([style, props.person, props.day.day.date, props.day.entries.map((e) => [e.start, e.kind === "visita" ? e.r.card.id : "l"]), props.day.night?.r.card.id]);
  // Si cambia el itinerario (otra persona, volver a generar), la imagen vieja ya no sirve.
  const current = img?.key === key ? img : null;
  useEffect(() => () => void (img && URL.revokeObjectURL(img.url)), [img]);
  const fileName = `itinerario-${props.day.day.date}${props.person ? "-" + props.person.toLowerCase() : ""}.jpg`;

  async function get() {
    if (current) return current;
    const blob = await drawDayImage({ ...props, style });
    const made = { key, url: URL.createObjectURL(blob), blob };
    setImg(made);
    return made;
  }
  async function run(kind: "ver" | "bajar") {
    setBusy(kind);
    setErr(null);
    try {
      const made = await get();
      if (kind === "ver") setShow(true);
      else {
        const a = document.createElement("a");
        a.href = made.url;
        a.download = fileName;
        a.click();
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function share() {
    if (!current) return;
    const file = new File([current.blob], fileName, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: props.title }).catch(() => {});
  }
  const canShare = typeof navigator !== "undefined" && !!navigator.canShare;
  const visible = show && current;
  function pickStyle(s: MapStyle) {
    setStyle(s);
    try {
      localStorage.setItem("viaje:estilo-mapa", s);
    } catch {}
    if (show) setShow(false);
  }

  return (
    <div className="space-y-2 border-t border-line p-4">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">Mapa:</span>
        {(["oscuro", "color"] as MapStyle[]).map((s) => (
          <button
            key={s}
            onClick={() => pickStyle(s)}
            className={cx("rounded-full px-3 py-1 font-semibold", style === s ? "bg-white text-black" : "bg-white/10")}
          >
            {s === "oscuro" ? "🌙 Oscuro" : "🎨 Color"}
          </button>
        ))}
      </div>
      {visible && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={current.url} alt={`Recorrido del ${props.title}`} className="w-full rounded-2xl" />
      )}
      <div className={cx("grid gap-2", visible && canShare ? "grid-cols-3" : "grid-cols-2")}>
        <button
          onClick={() => (visible ? setShow(false) : run("ver"))}
          disabled={!!busy}
          className="rounded-2xl bg-white/10 py-3 font-semibold disabled:opacity-50"
        >
          {busy === "ver" ? "Dibujando…" : visible ? "Ocultar" : "🖼️ Ver imagen"}
        </button>
        <button onClick={() => run("bajar")} disabled={!!busy} className="rounded-2xl bg-accent py-3 font-bold disabled:opacity-50">
          {busy === "bajar" ? "Dibujando…" : "⬇️ Descargar"}
        </button>
        {visible && canShare && (
          <button onClick={share} className="rounded-2xl bg-white/10 py-3 font-semibold">
            📤 Compartir
          </button>
        )}
      </div>
      {err && <p className="text-sm text-no">{err}</p>}
    </div>
  );
}

// Descarga el itinerario entero en PDF: portada con el resumen y una página por día (con su mapa).
function DownloadAll({ plan, trip, city }: { plan: Itinerary; trip: Trip; city: CityId }) {
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setErr(null);
    try {
      const pages = await cityPages(trip, city, plan, readMapStyle(), setStatus);
      setStatus("Armando el PDF…");
      downloadBlob(buildPdf(pages), `itinerario-${city}${plan.person ? "-" + plan.person.toLowerCase() : ""}.pdf`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setStatus(null);
    }
  }

  return (
    <div>
      <button onClick={run} disabled={!!status} className="w-full rounded-2xl bg-white py-3 font-bold text-black disabled:opacity-60">
        {status ?? `📄 Descargar todo el itinerario${plan.person ? ` de ${plan.person}` : ""} (PDF)`}
      </button>
      {err && <p className="mt-2 text-sm text-no">{err}</p>}
    </div>
  );
}

// Controles de una parada en modo edición: orden, día, duración y sacar.
function EditControls({ v, edit, day, night }: { v: Visit; edit: EditApi; day: number; night?: boolean }) {
  const id = v.r.card.id;
  const minutes = v.end - v.start;
  const btn = "rounded-lg bg-white/10 px-2.5 py-1.5 text-sm font-semibold active:bg-white/20";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl bg-white/5 p-2">
      {!night && !v.fullDay && (
        <span className="cursor-grab px-1 text-lg text-muted" title="Arrastrá para moverlo">
          ⠿
        </span>
      )}
      {!night && !v.fullDay && (
        <>
          <button onClick={() => edit.up(id)} className={btn} aria-label="Subir">
            ↑
          </button>
          <button onClick={() => edit.down(id)} className={btn} aria-label="Bajar">
            ↓
          </button>
        </>
      )}
      {!v.fullDay && (
        <span className="flex items-center gap-1">
          <button onClick={() => edit.duration(id, minutes - 15)} className={btn} aria-label="15 minutos menos">
            −
          </button>
          <span className="w-16 text-center text-sm tabular-nums">{minutesLabel(minutes)}</span>
          <button onClick={() => edit.duration(id, minutes + 15)} className={btn} aria-label="15 minutos más">
            +
          </button>
        </span>
      )}
      <select
        value={day}
        onChange={(e) => edit.toDay(id, Number(e.target.value))}
        className="rounded-lg bg-white/10 px-2 py-1.5 text-sm"
        style={{ colorScheme: "dark" }}
        aria-label="Pasar a otro día"
      >
        {edit.days.map((label, i) => (
          <option key={i} value={i} className="bg-[#1a1822] text-white">
            {i === day ? `📅 ${label}` : `→ ${label}`}
          </option>
        ))}
      </select>
      <button onClick={() => edit.remove(id)} className="ml-auto rounded-lg bg-no/15 px-2.5 py-1.5 text-sm font-semibold text-no">
        ✕ Sacar
      </button>
    </div>
  );
}

function Leftovers({ title, items, edit, mine }: { title: string; items: Itinerary["leftovers"]; edit: EditApi | null; mine?: boolean }) {
  if (!items.length) return null;
  return (
    <section className="rounded-3xl border border-line bg-surface p-4">
      <h2 className="font-display text-xl font-extrabold">{title}</h2>
      <ul className="mt-2 space-y-2">
        {items.map((l) => (
          <li key={l.r.card.id} className="text-sm">
            <b>
              {l.r.card.emoji} {l.r.card.name}
            </b>{" "}
            <span className="text-muted">· {l.reason}</span>
            {edit && (
              <select
                value=""
                onChange={(e) => e.target.value && edit.add(l.r, Number(e.target.value), !!mine)}
                className="mt-1 block rounded-xl bg-accent px-2 py-1.5 text-sm font-bold text-white"
                style={{ colorScheme: "dark" }}
              >
                <option value="" className="bg-[#1a1822] text-white">
                  ＋ Agregar al…
                </option>
                {edit.days.map((label, i) => (
                  <option key={i} value={i} className="bg-[#1a1822] text-white">
                    {label}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function VisitRow({ v, edit, day, nextId }: { v: Visit; edit: EditApi | null; day: number; nextId: string | null }) {
  const id = v.r.card.id;
  // Mitad de arriba de la parada: queda antes; mitad de abajo: queda después.
  const side = (e: React.DragEvent<HTMLLIElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientY < box.top + box.height / 2 ? `antes:${id}` : `despues:${id}`;
  };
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
      <li
        className={cx(
          "flex gap-3 py-2",
          edit && !v.fullDay && "cursor-grab rounded-2xl transition",
          edit?.dragging === v.r.card.id && "opacity-40",
          edit?.over === `antes:${id}` && "border-t-4 border-accent",
          edit?.over === `despues:${id}` && "border-b-4 border-accent",
        )}
        draggable={!!edit && !v.fullDay}
        onDragStart={(e) => {
          if (!edit) return;
          e.dataTransfer.setData("text/plain", v.r.card.id);
          e.dataTransfer.effectAllowed = "move";
          edit.setDragging(v.r.card.id);
        }}
        onDragEnd={() => {
          edit?.setDragging(null);
          edit?.setOver(null);
        }}
        onDragOver={(e) => {
          if (!edit?.dragging || edit.dragging === id) return;
          e.preventDefault();
          e.stopPropagation();
          const key = side(e);
          if (edit.over !== key) edit.setOver(key);
        }}
        onDrop={(e) => {
          if (!edit?.dragging || edit.dragging === id) return;
          e.preventDefault();
          e.stopPropagation();
          // "Después de esta" = antes de la siguiente (o al final del día si es la última).
          const after = side(e).startsWith("despues");
          const beforeId = after ? (nextId === edit.dragging ? null : nextId) : id;
          if (!(after && nextId === edit.dragging)) edit.drop(edit.dragging, day, beforeId);
          edit.setDragging(null);
          edit.setOver(null);
        }}
      >
        <span className="w-12 shrink-0 pt-0.5 text-right text-sm tabular-nums">{fmt(v.start)}</span>
        <div className="flex-1">
          <VisitBody v={v} />
          {edit && <EditControls v={v} edit={edit} day={day} />}
        </div>
      </li>
    </>
  );
}

function VisitBody({ v }: { v: Visit }) {
  const c = v.r.card;
  const cat = CATEGORY[v.r.category];
  return (
    <div className="flex gap-3">
      <Photo card={c} collage={false} emojiSize="text-2xl" className="h-14 w-14 shrink-0 overflow-hidden rounded-xl" />
      <div className="min-w-0 flex-1">
        <div className="font-bold leading-tight">
          {c.emoji} {c.name}
        </div>
        <div className="mt-0.5 text-xs text-muted">
          {v.fullDay ? `Todo el día, hasta las ${fmt(v.end)} (incluye ir y volver)` : `${fmt(v.start)} a ${fmt(v.end)}`}
          {v.variantLabel ? ` · ${v.variantLabel}` : ""}
          {v.lunch ? " · se almuerza acá" : ""}
        </div>
        {v.warn && <div className="mt-1 text-xs font-semibold text-no">⚠️ {v.warn}</div>}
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
