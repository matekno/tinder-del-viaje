"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Qr } from "@/components/tv/Qr";
import { ensureAdmin, sendJSON, usePolling } from "@/lib/client";
import type { CityId, Trip } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, memberColor } from "@/lib/ui";

type Progress = { total: Record<CityId, number>; members: Record<string, Record<CityId, number>>; revealed: Record<CityId, boolean> };

export function Lobby({ trip, onTutorial }: { trip: Trip; onTutorial: () => void }) {
  const router = useRouter();
  const { data, setData } = usePolling<Progress>("/api/progress", 3000);
  const [justDone, setJustDone] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const prev = useRef<Progress | null>(null);

  // Animación chica cuando alguien termina una ciudad
  useEffect(() => {
    if (!data) return;
    const before = prev.current;
    if (before) {
      for (const m of trip.members)
        for (const c of trip.cities) {
          const t = data.total[c.id];
          if (t && data.members[m][c.id] >= t && (before.members[m]?.[c.id] ?? 0) < t) {
            const key = `${m}:${c.id}`;
            setJustDone((j) => [...j, key]);
            setTimeout(() => setJustDone((j) => j.filter((k) => k !== key)), 4000);
          }
        }
    }
    prev.current = data;
  }, [data, trip.members, trip.cities]);

  async function reveal(city: CityId, revealed = true) {
    if (!(await ensureAdmin())) return;
    await sendJSON("/api/admin/reveal", "POST", { city, revealed }, true);
    if (data) setData({ ...data, revealed: { ...data.revealed, [city]: revealed } });
    if (revealed) router.push(`/tv/show/${city}`);
  }

  async function reset(city?: CityId) {
    const what = city ? `los votos de ${CITY_NAMES[city]}` : "TODOS los votos de las dos ciudades";
    if (!window.confirm(`¿Seguro que querés borrar ${what}? No se puede deshacer.`)) return;
    if (!(await ensureAdmin())) return;
    await sendJSON("/api/admin/reset", "POST", city ? { city } : {}, true);
    setMenu(false);
  }

  const finished = (c: CityId) => (data ? trip.members.filter((m) => data.members[m][c] >= data.total[c]).length : 0);

  return (
    <div className="flex h-full flex-col px-[100px] py-[70px]">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[30px] font-bold uppercase tracking-[0.3em] text-accent">{trip.name}</div>
          <h1 className="mt-2 font-display text-[96px] font-extrabold leading-none">Votando…</h1>
          <p className="mt-4 text-[34px] text-white/60">Acá solo se ve cuántas cartas va cada uno. Nada de votos.</p>
        </div>
        <Qr size={220} />
      </div>

      <div className="mt-12 grid flex-1 grid-cols-[260px_1fr_1fr] content-start gap-x-12 gap-y-6">
        <div />
        {trip.cities.map((c) => (
          <div key={c.id} className="flex items-baseline justify-between font-display text-[44px] font-extrabold">
            <span>
              {CITY_FLAGS[c.id]} {c.name}
            </span>
            <span className="text-[30px] font-semibold text-white/50">
              {finished(c.id)}/{trip.members.length} listos
            </span>
          </div>
        ))}
        {trip.members.map((m) => (
          <Row key={m} m={m} trip={trip} data={data} justDone={justDone} />
        ))}
      </div>

      <div className="mt-6 flex items-center gap-5">
        {trip.cities.map((c) =>
          data?.revealed[c.id] ? (
            <Link key={c.id} href={`/tv/show/${c.id}`} className="rounded-3xl bg-white/10 px-10 py-6 text-[36px] font-bold">
              ▶ Presentar {c.name}
            </Link>
          ) : (
            <button key={c.id} onClick={() => reveal(c.id)} className="rounded-3xl bg-accent px-10 py-6 text-[36px] font-bold">
              🔓 Revelar {c.name}
            </button>
          ),
        )}
        {trip.cities
          .filter((c) => data?.revealed[c.id])
          .map((c) => (
            <Link key={`mesa-${c.id}`} href={`/tv/mesa/${c.id}`} className="rounded-3xl bg-white/10 px-8 py-6 text-[30px] font-semibold">
              🗳️ Mesa {c.name}
            </Link>
          ))}
        <Link href="/tv/mapa/londres" className="rounded-3xl bg-white/10 px-8 py-6 text-[30px] font-semibold">
          🗺️ Mapa
        </Link>
        <div className="flex-1" />
        <button onClick={onTutorial} className="rounded-3xl bg-white/5 px-8 py-6 text-[28px] text-white/70">
          Ver tutorial
        </button>
        <div className="relative">
          <button onClick={() => setMenu((x) => !x)} className="rounded-3xl bg-white/5 px-7 py-6 text-[28px] text-white/70" aria-label="Opciones del host">
            ⚙️
          </button>
          {menu && (
            <div className="absolute bottom-24 right-0 w-[520px] overflow-hidden rounded-3xl border border-line bg-surface text-[26px] shadow-2xl">
              {trip.cities
                .filter((c) => data?.revealed[c.id])
                .map((c) => (
                  <button key={c.id} onClick={() => reveal(c.id, false).then(() => setMenu(false))} className="block w-full px-7 py-5 text-left hover:bg-white/5">
                    🙈 Volver a ocultar {c.name}
                  </button>
                ))}
              {trip.cities.map((c) => (
                <button key={c.id} onClick={() => reset(c.id)} className="block w-full border-t border-line px-7 py-5 text-left text-no hover:bg-white/5">
                  Borrar votos de {c.name}
                </button>
              ))}
              <button onClick={() => reset()} className="block w-full border-t border-line px-7 py-5 text-left font-bold text-no hover:bg-white/5">
                Borrar todos los votos
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ m, trip, data, justDone }: { m: string; trip: Trip; data: Progress | null; justDone: string[] }) {
  return (
    <>
      <div className="flex items-center gap-5">
        <Avatar name={m} members={trip.members} size="lg" />
        <span className="font-display text-[44px] font-bold">{m}</span>
      </div>
      {trip.cities.map((c) => {
        const total = data?.total[c.id] ?? 0;
        const done = data?.members[m]?.[c.id] ?? 0;
        const complete = total > 0 && done >= total;
        const celebrating = justDone.includes(`${m}:${c.id}`);
        return (
          <div key={c.id} className="relative flex items-center gap-6">
            <div className="h-9 flex-1 overflow-hidden rounded-full bg-white/10">
              <motion.div
                className="h-full rounded-full"
                style={{ background: complete ? "#22c55e" : memberColor(m, trip.members) }}
                animate={{ width: total ? `${(done / total) * 100}%` : 0 }}
                transition={{ type: "spring", damping: 20 }}
              />
            </div>
            <span className="w-[130px] text-right text-[32px] font-semibold tabular-nums text-white/70">
              {complete ? "✅" : `${done}/${total}`}
            </span>
            <AnimatePresence>
              {celebrating && (
                <motion.div
                  className="absolute -top-6 left-1/2 text-[64px]"
                  initial={{ scale: 0, y: 20, opacity: 0 }}
                  animate={{ scale: 1.2, y: -20, opacity: 1 }}
                  exit={{ opacity: 0, y: -60 }}
                >
                  🎉
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </>
  );
}
