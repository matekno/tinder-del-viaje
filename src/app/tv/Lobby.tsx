"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Qr } from "@/components/tv/Qr";
import { ensureAdmin, getJSON, sendJSON, setAdminKey, useIsAdmin, usePolling } from "@/lib/client";
import type { Card, CityId, Trip } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, cx, memberColor, cityVoters, canVote } from "@/lib/ui";

type Progress = { total: Record<CityId, number>; members: Record<string, Record<CityId, number>>; revealed: Record<CityId, boolean> };

export function Lobby({ trip, onTutorial }: { trip: Trip; onTutorial: () => void }) {
  const router = useRouter();
  const { data, setData } = usePolling<Progress>("/api/progress", 3000);
  const [justDone, setJustDone] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [extras, setExtras] = useState<Card[] | null>(null);
  const admin = useIsAdmin();
  const prev = useRef<Progress | null>(null);

  // Animación chica cuando alguien termina una ciudad
  useEffect(() => {
    if (!data) return;
    const before = prev.current;
    if (before) {
      for (const c of trip.cities)
        if ((data.total[c.id] ?? 0) > (before.total[c.id] ?? 0)) {
          setNotice(`✨ Se sumó una carta nueva a ${c.name}`);
          setTimeout(() => setNotice(null), 6000);
        }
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
    const what = city ? `los votos de ${CITY_NAMES[city]}` : "TODOS los votos de todas las ciudades";
    if (!window.confirm(`¿Seguro que querés borrar ${what}? No se puede deshacer.`)) return;
    if (!(await ensureAdmin())) return;
    await sendJSON("/api/admin/reset", "POST", city ? { city } : {}, true);
    setMenu(false);
  }

  function flash(text: string) {
    setNotice(text);
    setTimeout(() => setNotice(null), 4000);
  }

  // Solo verifica y guarda la clave: no revela ni borra nada.
  async function login() {
    setMenu(false);
    if (await ensureAdmin()) flash("🔑 Listo: estás como admin");
  }

  function logout() {
    setMenu(false);
    setAdminKey(null);
    flash("🔒 Saliste de admin");
  }

  async function openExtras() {
    setMenu(false);
    const lists = await Promise.all(trip.cities.map((c) => getJSON<{ cards: Card[] }>(`/api/cards?city=${c.id}`)));
    setExtras(lists.flatMap((l) => l.cards.filter((c) => c.custom)));
  }

  async function removeExtra(card: Card) {
    if (!window.confirm(`¿Sacar "${card.name}" de ${CITY_NAMES[card.city]}? Los votos que tenga dejan de contar.`)) return;
    if (!(await ensureAdmin())) return;
    await sendJSON("/api/cards", "DELETE", { id: card.id }, true);
    setExtras((list) => (list ?? []).filter((c) => c.id !== card.id));
  }

  const anyRevealed = trip.cities.some((c) => data?.revealed[c.id]);
  const many = trip.cities.length > 2;
  const finished = (c: CityId) => (data ? cityVoters(trip, c).filter((m) => data.members[m][c] >= data.total[c]).length : 0);

  return (
    <div className="relative flex h-full flex-col px-[100px] py-[48px]">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[30px] font-bold uppercase tracking-[0.3em] text-accent">{trip.name}</div>
          <h1 className="mt-1 font-display text-[88px] font-extrabold leading-none">Votando…</h1>
          <p className="mt-3 text-[32px] text-white/60">Acá solo se ve cuántas cartas va cada uno. Nada de votos.</p>
          <p className="mt-1 text-[26px] text-white/40">¿Falta algo? Desde el celu se pueden agregar cartas: van al final de la pila de todos.</p>
        </div>
        <Qr size={180} />
      </div>

      <div
        className={cx("mt-8 grid flex-1 content-start gap-y-2", many ? "gap-x-8" : "gap-x-12")}
        style={{ gridTemplateColumns: `${trip.cities.length > 4 ? 210 : 260}px repeat(${trip.cities.length}, 1fr)` }}
      >
        <div />
        {trip.cities.map((c) => (
          <div
            key={c.id}
            className={cx("flex font-display font-extrabold", many ? "flex-col text-[38px] leading-tight" : "items-baseline justify-between text-[44px]")}
          >
            <span className="whitespace-nowrap">
              {CITY_FLAGS[c.id]} {c.name}
            </span>
            <span className={cx("font-semibold text-white/50", many ? "text-[24px]" : "text-[30px]")}>
              {finished(c.id)}/{cityVoters(trip, c.id).length} listos
            </span>
          </div>
        ))}
        {trip.members.map((m) => (
          <Row key={m} m={m} trip={trip} data={data} justDone={justDone} />
        ))}
      </div>

      <div className={cx("mt-5 flex flex-wrap items-center", many ? "gap-3" : "gap-5")}>
        {trip.cities.map((c) =>
          data?.revealed[c.id] ? (
            <Link
              key={c.id}
              href={`/tv/show/${c.id}`}
              className={cx("whitespace-nowrap rounded-3xl bg-white/10 font-bold", many ? "px-6 py-4 text-[26px]" : "px-8 py-5 text-[32px]")}
            >
              ▶ Presentar {c.name}
            </Link>
          ) : (
            <button
              key={c.id}
              onClick={() => reveal(c.id)}
              className={cx("whitespace-nowrap rounded-3xl bg-accent font-bold", many ? "px-6 py-4 text-[26px]" : "px-9 py-5 text-[34px]")}
            >
              🔓 Revelar {c.name}
            </button>
          ),
        )}
        {trip.cities
          .filter((c) => data?.revealed[c.id])
          .map((c) => (
            <Link key={`mesa-${c.id}`} href={`/tv/mesa/${c.id}`} className="whitespace-nowrap rounded-3xl bg-white/10 px-7 py-5 text-[30px] font-semibold">
              🗳️ Mesa {c.name}
            </Link>
          ))}
        <Link href="/tv/mapa/londres" className="whitespace-nowrap rounded-3xl bg-white/10 px-7 py-5 text-[30px] font-semibold">
          🗺️ Mapa
        </Link>
        <div className="flex-1" />
        {!anyRevealed && (
          <button onClick={onTutorial} className="whitespace-nowrap rounded-3xl bg-white/5 px-8 py-5 text-[28px] text-white/70">
            Ver tutorial
          </button>
        )}
        <div className="relative">
          <button
            onClick={() => setMenu((x) => !x)}
            className={cx("whitespace-nowrap rounded-3xl px-7 py-5 text-[28px]", admin ? "bg-si/15 font-semibold text-si" : "bg-white/5 text-white/70")}
            aria-label="Opciones del host"
          >
            {admin ? "🔑 ⚙️" : "⚙️"}
          </button>
          {menu && (
            <div className="absolute bottom-24 right-0 w-[520px] overflow-hidden rounded-3xl border border-line bg-surface text-[26px] shadow-2xl">
              {admin ? (
                <button onClick={logout} className="block w-full px-7 py-5 text-left hover:bg-white/5">
                  🔒 Salir de admin
                </button>
              ) : (
                <button onClick={login} className="block w-full px-7 py-5 text-left font-bold text-si hover:bg-white/5">
                  🔑 Entrar como admin
                </button>
              )}
              {trip.cities
                .filter((c) => data?.revealed[c.id])
                .map((c) => (
                  <button key={c.id} onClick={() => reveal(c.id, false).then(() => setMenu(false))} className="block w-full border-t border-line px-7 py-5 text-left hover:bg-white/5">
                    🙈 Volver a ocultar {c.name}
                  </button>
                ))}
              {trip.cities.map((c) => (
                <button key={c.id} onClick={() => reset(c.id)} className="block w-full border-t border-line px-7 py-5 text-left text-no hover:bg-white/5">
                  Borrar votos de {c.name}
                </button>
              ))}
              <button onClick={openExtras} className="block w-full border-t border-line px-7 py-5 text-left hover:bg-white/5">
                ✨ Cartas agregadas
              </button>
              {anyRevealed && (
                <button
                  onClick={() => {
                    setMenu(false);
                    onTutorial();
                  }}
                  className="block w-full border-t border-line px-7 py-5 text-left hover:bg-white/5"
                >
                  📖 Ver tutorial
                </button>
              )}
              <button onClick={() => reset()} className="block w-full border-t border-line px-7 py-5 text-left font-bold text-no hover:bg-white/5">
                Borrar todos los votos
              </button>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {notice && (
          <motion.div
            className="pointer-events-none absolute left-1/2 top-[60px] -translate-x-1/2 rounded-full bg-accent px-12 py-5 font-display text-[40px] font-extrabold shadow-2xl"
            initial={{ y: -40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -40, opacity: 0 }}
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      {extras && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70" onClick={() => setExtras(null)}>
          <div className="max-h-[820px] w-[1100px] overflow-y-auto rounded-[40px] border border-line bg-surface p-12" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[56px] font-extrabold">✨ Cartas agregadas</h2>
              <button onClick={() => setExtras(null)} className="rounded-2xl bg-white/10 px-7 py-4 text-[28px] font-semibold">
                Cerrar
              </button>
            </div>
            {extras.length === 0 && <p className="mt-8 text-[32px] text-white/60">Todavía nadie agregó cartas.</p>}
            <ul className="mt-8 space-y-4">
              {extras.map((c) => (
                <li key={c.id} className="flex items-center gap-6 rounded-3xl bg-white/5 px-8 py-5 text-[30px]">
                  <span className="text-[48px]">{c.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{c.name}</div>
                    <div className="truncate text-[24px] text-white/50">
                      {CITY_FLAGS[c.city]} {CITY_NAMES[c.city]} · {trip.zones[c.city][c.zone] ?? c.zone} · {c.price.label}
                    </div>
                  </div>
                  <button onClick={() => removeExtra(c)} className="rounded-2xl bg-no/15 px-7 py-4 text-[26px] font-semibold text-no">
                    Sacar
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ m, trip, data, justDone }: { m: string; trip: Trip; data: Progress | null; justDone: string[] }) {
  return (
    <>
      <div className="flex items-center gap-5">
        <Avatar name={m} members={trip.members} size="lg" />
        <span className={cx("font-display font-bold", trip.cities.length > 4 ? "text-[36px]" : "text-[44px]")}>{m}</span>
      </div>
      {trip.cities.map((c) => {
        if (!canVote(trip, m, c.id))
          return (
            <div key={c.id} className="flex items-center justify-center text-[28px] text-white/30">
              No vota acá
            </div>
          );
        const total = data?.total[c.id] ?? 0;
        const done = data?.members[m]?.[c.id] ?? 0;
        const complete = total > 0 && done >= total;
        const celebrating = justDone.includes(`${m}:${c.id}`);
        return (
          <div key={c.id} className={cx("relative flex items-center", trip.cities.length > 4 ? "gap-3" : "gap-6")}>
            <div className="h-9 flex-1 overflow-hidden rounded-full bg-white/10">
              <motion.div
                className="h-full rounded-full"
                style={{ background: complete ? "#22c55e" : memberColor(m, trip.members) }}
                animate={{ width: total ? `${(done / total) * 100}%` : 0 }}
                transition={{ type: "spring", damping: 20 }}
              />
            </div>
            <span className={cx("text-right font-semibold tabular-nums text-white/70", trip.cities.length > 4 ? "w-[78px] text-[22px]" : "w-[130px] text-[32px]")}>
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
