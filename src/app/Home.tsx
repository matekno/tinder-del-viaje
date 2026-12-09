"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Avatar } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { getJSON, setMember, useMember } from "@/lib/client";
import { downloadBlob, tripPdf } from "@/lib/itineraryPdf";
import { joinEs } from "@/lib/ui";
import type { CityId, MyVote, Trip } from "@/lib/types";
import { CITY_FLAGS, canVote, cx, memberColor } from "@/lib/ui";

type Progress = { total: Record<CityId, number>; members: Record<string, Record<CityId, number>>; revealed: Record<CityId, boolean> };

export function Home({ trip }: { trip: Trip }) {
  const member = useMember();
  if (member === undefined) return null;
  if (!member || !trip.members.includes(member)) return <WhoAreYou trip={trip} />;
  return <Cities trip={trip} member={member} />;
}

function WhoAreYou({ trip }: { trip: Trip }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-10 pt-12">
      <p className="text-sm font-semibold uppercase tracking-[0.3em] text-accent">{trip.name}</p>
      <h1 className="mt-2 font-display text-5xl font-extrabold leading-none">¿Quién sos?</h1>
      <p className="mt-3 text-muted">Elegí tu nombre para empezar a votar.</p>
      <div className="mt-8 grid grid-cols-2 gap-3">
        {trip.members.map((m, i) => (
          <motion.button
            key={m}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => setMember(m)}
            className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 text-left text-xl font-bold last:col-span-2"
            style={{ boxShadow: `inset 4px 0 0 ${memberColor(m, trip.members)}` }}
          >
            <Avatar name={m} members={trip.members} />
            {m}
          </motion.button>
        ))}
      </div>
    </main>
  );
}

function Cities({ trip, member }: { trip: Trip; member: string }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [musts, setMusts] = useState<Record<string, number>>({});

  useEffect(() => {
    getJSON<Progress>("/api/progress").then(setProgress).catch(() => {});
    for (const c of trip.cities) {
      if (!canVote(trip, member, c.id)) continue;
      getJSON<{ votes: Record<string, MyVote> }>(`/api/my-votes?member=${encodeURIComponent(member)}&city=${c.id}`)
        .then((d) => setMusts((m) => ({ ...m, [c.id]: Object.values(d.votes).filter((v) => v.value === "imperdible").length })))
        .catch(() => {});
    }
  }, [member, trip]);

  const limit = trip.settings.must_limit_per_city;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-10">
      <PhoneHeader title={trip.name} member={member} members={trip.members} />
      <div className="px-5">
        <h1 className="mt-2 font-display text-4xl font-extrabold">Hola, {member} 👋</h1>
        <p className="mt-1 text-muted">Votá cada ciudad en el orden que quieras. Nadie ve tus votos hasta el final.</p>
      </div>
      <Link href="/viaje" className="mx-5 mt-5 flex items-center justify-between gap-3 rounded-3xl border border-line bg-surface p-5">
        <div>
          <div className="font-display text-2xl font-extrabold">🧳 El viaje</div>
          <div className="mt-1 text-sm text-muted">Vuelos, traslados y check-in, día por día.</div>
        </div>
        <span className="text-2xl text-muted">›</span>
      </Link>
      <div className="mt-6 space-y-4 px-5">
        {trip.cities.map((c) => {
          const total = progress?.total[c.id] ?? 0;
          const done = progress?.members[member]?.[c.id] ?? 0;
          const revealed = progress?.revealed[c.id];
          const complete = total > 0 && done >= total;
          if (!canVote(trip, member, c.id))
            return (
              <div key={c.id} className="overflow-hidden rounded-3xl border border-line bg-surface/60">
                <div className="p-5 pb-3">
                  <div className="font-display text-3xl font-extrabold text-white/60">
                    {CITY_FLAGS[c.id]} {c.name}
                  </div>
                  <div className="mt-1 text-sm text-muted">No votás en esta ciudad.</div>
                </div>
                <div className="grid grid-cols-3 gap-2 p-4 pt-1">
                  {revealed && (
                    <Link href={`/resultados/${c.id}`} className="col-span-2 rounded-2xl bg-white/10 py-3 text-center font-bold">
                      Ver resultados
                    </Link>
                  )}
                  <Link href={`/mapa/${c.id}`} className={cx("rounded-2xl bg-white/10 py-3 text-center font-semibold", !revealed && "col-span-3")}>
                    Mapa
                  </Link>
                </div>
              </div>
            );
          return (
            <div key={c.id} className="overflow-hidden rounded-3xl border border-line bg-surface">
              <div className="flex items-center justify-between p-5 pb-3">
                <div>
                  <div className="font-display text-3xl font-extrabold">
                    {CITY_FLAGS[c.id]} {c.name}
                  </div>
                  <div className="mt-1 text-sm text-muted">
                    {progress ? `${done} de ${total}` : "…"} · ⭐ {musts[c.id] ?? 0} de {limit}
                  </div>
                </div>
                {complete && !revealed && <span className="rounded-full bg-si/20 px-3 py-1 text-xs font-bold text-si">¡Listo!</span>}
                {revealed && <span className="rounded-full bg-accent/20 px-3 py-1 text-xs font-bold text-accent">Revelada</span>}
              </div>
              <div className="mx-5 h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-accent transition-all" style={{ width: total ? `${(done / total) * 100}%` : 0 }} />
              </div>
              <div className="grid grid-cols-3 gap-2 p-4">
                {revealed ? (
                  <>
                    <Link href={`/resultados/${c.id}`} className="col-span-2 rounded-2xl bg-accent py-3 text-center font-bold">
                      Ver resultados
                    </Link>
                    <Link href={`/itinerario/${c.id}`} className="order-last col-span-3 rounded-2xl bg-white/10 py-2.5 text-center text-sm font-semibold">
                      🗓️ Itinerario
                    </Link>
                  </>
                ) : (
                  <Link href={`/votar/${c.id}`} className="col-span-2 rounded-2xl bg-accent py-3 text-center font-bold">
                    {done === 0 ? "Empezar" : complete ? "Ver el final" : "Seguir votando"}
                  </Link>
                )}
                <Link href={`/mapa/${c.id}`} className="rounded-2xl bg-white/10 py-3 text-center font-semibold">
                  Mapa
                </Link>
                {!revealed && done > 0 && (
                  <Link href={`/mis-votos/${c.id}`} className="rounded-2xl bg-white/5 py-2.5 text-center text-sm font-semibold">
                    Mis votos
                  </Link>
                )}
                {!revealed && (
                  <Link
                    href={`/agregar/${c.id}`}
                    className={cx("rounded-2xl bg-white/5 py-2.5 text-center text-sm font-semibold", done > 0 ? "col-span-2" : "col-span-3")}
                  >
                    ＋ Agregar una carta
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <TripPdfButton trip={trip} member={member} revealed={trip.cities.filter((c) => progress?.revealed[c.id]).map((c) => c.name)} />
    </main>
  );
}

// Un solo PDF con el viaje entero: cada ciudad revelada con su portada y sus días (el itinerario de quien está en este celu).
function TripPdfButton({ trip, member, revealed }: { trip: Trip; member: string; revealed: string[] }) {
  const [status, setStatus] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    setNote(null);
    try {
      const { blob, included, missing } = await tripPdf(trip, member, setStatus);
      if (!blob) {
        setNote("Todavía no se reveló ninguna ciudad.");
        return;
      }
      downloadBlob(blob, `itinerario-completo-${member.toLowerCase()}.pdf`);
      setNote(`Incluye ${joinEs(included)}.${missing.length ? ` Falta revelar ${joinEs(missing)}.` : ""}`);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setStatus(null);
    }
  }

  return (
    <div className="mt-6 px-5">
      <button
        onClick={run}
        disabled={!!status || !revealed.length}
        className="w-full rounded-3xl bg-white py-4 font-display text-lg font-extrabold text-black disabled:opacity-50"
      >
        {status ?? "📄 Descargar itinerario completo"}
      </button>
      <p className="mt-2 text-center text-xs text-muted">
        {note ??
          (revealed.length
            ? `Un PDF con ${joinEs(revealed)}: tu itinerario día por día, con los mapas.`
            : "Se habilita cuando se revele alguna ciudad.")}
      </p>
    </div>
  );
}

