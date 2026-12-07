"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, AvatarStack } from "@/components/Avatar";
import { Photo } from "@/components/Photo";
import { Toast } from "@/components/Toast";
import { VoteBar } from "@/components/VoteBar";
import { ensureAdmin, getAdminKey, sendJSON, usePolling } from "@/lib/client";
import { effective } from "@/lib/results";
import type { CardResult, CityId, Decision, DecisionStatus, Results, Trip } from "@/lib/types";
import { CATEGORY, CITY_FLAGS, CITY_NAMES, cx, minutesLabel, money, nextCity, cityVoters } from "@/lib/ui";

const STATUS: { id: DecisionStatus; emoji: string; label: string; color: string; key: string }[] = [
  { id: "va", emoji: "✅", label: "Va", color: "#22c55e", key: "1" },
  { id: "quizas", emoji: "🤔", label: "Si da el tiempo", color: "#f59e0b", key: "2" },
  { id: "nofue", emoji: "❌", label: "Ya fue", color: "#f43f5e", key: "3" },
];

const FILTERS = [
  { id: "todas", label: "Todas" },
  { id: "sin", label: "Sin marcar" },
  { id: "match", label: "Matches" },
  { id: "subgrupo", label: "Subgrupos" },
  { id: "capricho", label: "Caprichos" },
  { id: "descartada", label: "Cementerio" },
] as const;

export function Mesa({ trip, city }: { trip: Trip; city: CityId }) {
  const { data: results, error } = usePolling<Results>(`/api/results?city=${city}`, 0);
  const { data: remote } = usePolling<{ decisions: Record<string, Decision> }>(`/api/decisions?city=${city}`, 4000);
  const [local, setLocal] = useState<Record<string, Decision | null>>({});
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("todas");
  const [selected, setSelected] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);

  const decisions = useMemo(() => {
    const out: Record<string, Decision> = { ...(remote?.decisions ?? {}) };
    for (const [id, d] of Object.entries(local)) {
      if (d) out[id] = d;
      else delete out[id];
    }
    return out;
  }, [remote, local]);

  const ordered = useMemo(() => (results ? [...results.matches, ...results.subgrupos, ...results.caprichos, ...results.cementerio] : []), [results]);
  const rank = useMemo(() => new Map(results?.matches.map((r, i) => [r.card.id, i + 1]) ?? []), [results]);

  const list = useMemo(
    () =>
      ordered.filter((r) => {
        if (filter === "todas") return true;
        if (filter === "sin") return !decisions[r.card.id];
        if (filter === "match") return r.category === "match" || r.category === "total";
        return r.category === filter;
      }),
    [ordered, filter, decisions],
  );

  const save = useCallback(
    async (r: CardResult, status: DecisionStatus | null, variant?: string | null) => {
      if (!getAdminKey() && !(await ensureAdmin())) return;
      const current = decisions[r.card.id];
      const nextVariant = variant !== undefined ? variant : current?.variant ?? (r.card.variants?.length ? r.topVariant : null);
      const next = status ? { status, variant: nextVariant } : null;
      setLocal((l) => ({ ...l, [r.card.id]: next }));
      try {
        await sendJSON("/api/admin/decision", "POST", { cardId: r.card.id, status, variant: next?.variant ?? null }, true);
      } catch (e) {
        setToast((e as Error).message);
        setLocal((l) => ({ ...l, [r.card.id]: current ?? null }));
      }
    },
    [decisions],
  );

  const toggle = useCallback(
    (r: CardResult, status: DecisionStatus) => save(r, decisions[r.card.id]?.status === status ? null : status),
    [decisions, save],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!list.length) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        setSelected((s) => Math.min(list.length - 1, s + 1));
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        setSelected((s) => Math.max(0, s - 1));
      } else {
        const st = STATUS.find((s) => s.key === e.key);
        const r = list[Math.min(selected, list.length - 1)];
        if (st && r) toggle(r, st.id);
        if (e.key === "0" && r) save(r, null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list, selected, toggle, save]);

  useEffect(() => {
    rowRefs.current[selected]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  if (error?.status === 403) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center p-10 text-center">
        <div className="text-7xl">🤫</div>
        <h1 className="mt-4 font-display text-5xl font-extrabold">Primero hay que revelar {CITY_NAMES[city]}</h1>
        <Link href="/tv?lobby" className="mt-8 rounded-2xl bg-accent px-8 py-4 text-xl font-bold">
          Ir al lobby
        </Link>
      </main>
    );
  }

  const counts = { va: 0, quizas: 0, nofue: 0, sin: 0 };
  let minutes = 0;
  let cost = 0;
  for (const r of ordered) {
    const d = decisions[r.card.id];
    if (!d) counts.sin++;
    else counts[d.status]++;
    if (d?.status === "va") {
      const e = effective(r.card, d.variant ?? r.topVariant);
      minutes += e.duration.minutes;
      cost += e.price.amount ?? 0;
    }
  }
  const available = results?.numbers.availableHours ?? 0;
  const hours = Math.round(minutes / 6) / 10;
  const mustCover = cityVoters(trip, city).map((m) => {
    const mine = ordered.filter((r) => r.musts.includes(m));
    return { m, has: mine.length > 0, covered: mine.some((r) => decisions[r.card.id]?.status === "va") };
  });
  const other: CityId = nextCity(trip, city);

  return (
    <main className="mx-auto min-h-dvh max-w-[1500px] px-8 pb-24 pt-6">
      <header className="flex flex-wrap items-center gap-4">
        <h1 className="font-display text-5xl font-extrabold">
          🗳️ La mesa: {CITY_FLAGS[city]} {CITY_NAMES[city]}
        </h1>
        <div className="flex-1" />
        <Link href={`/tv/mesa/${other}`} className="rounded-xl bg-white/10 px-4 py-2 font-semibold">
          {CITY_FLAGS[other]} {CITY_NAMES[other]}
        </Link>
        <Link href={`/tv/mapa/${city}`} className="rounded-xl bg-white/10 px-4 py-2 font-semibold">
          🗺️ Mapa
        </Link>
        <Link href={`/itinerario/${city}`} className="rounded-xl bg-accent px-4 py-2 font-semibold">
          🗓️ Itinerario
        </Link>
        <Link href={`/tv/show/${city}`} className="rounded-xl bg-white/10 px-4 py-2 font-semibold">
          ▶ Presentación
        </Link>
        <Link href="/tv?lobby" className="rounded-xl bg-white/5 px-4 py-2 text-muted">
          Lobby
        </Link>
      </header>
      <p className="mt-2 text-lg text-muted">
        Marquen lo que de verdad quieren hacer. Teclado: ↑ ↓ para moverse, 1 Va, 2 Si da el tiempo, 3 Ya fue, 0 borrar.
      </p>

      <section className="sticky top-0 z-20 -mx-8 mt-4 border-b border-line bg-bg/95 px-8 py-4 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-2xl font-bold">
          <span className="text-si">✅ {counts.va}</span>
          <span className="text-[#f59e0b]">🤔 {counts.quizas}</span>
          <span className="text-no">❌ {counts.nofue}</span>
          <span className="text-muted">Sin marcar {counts.sin}</span>
          <span className="h-8 w-px bg-line" />
          <span>
            ⏱ {hours} h <span className="text-muted">de {available} h</span>
          </span>
          <span>💷 {results ? money(cost, results.currency) : "…"} <span className="text-muted">por persona</span></span>
          <div className="flex-1" />
          <div className="flex items-center gap-2 text-base font-semibold">
            <span className="text-muted">Imperdibles cubiertos:</span>
            {mustCover.map((x) => (
              <span key={x.m} title={x.has ? (x.covered ? `${x.m}: tiene un imperdible que va` : `${x.m}: ninguno de sus imperdibles va todavía`) : `${x.m} no puso imperdibles`} className={cx("relative", !x.covered && "opacity-35")}>
                <Avatar name={x.m} members={trip.members} size="sm" />
                {x.covered && <span className="absolute -bottom-1 -right-1 text-xs">✅</span>}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full transition-all" style={{ width: `${available ? Math.min(100, (hours / available) * 100) : 0}%`, background: hours > available ? "#f43f5e" : "#22c55e" }} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => {
                setFilter(f.id);
                setSelected(0);
              }}
              className={cx("rounded-full px-4 py-1.5 font-semibold", filter === f.id ? "bg-white text-black" : "bg-white/10")}
            >
              {f.label}
            </button>
          ))}
        </div>
      </section>

      {!results && <div className="mt-6 h-40 animate-pulse rounded-2xl bg-surface" />}
      <ul className="mt-4 space-y-2">
        {list.map((r, i) => {
          const d = decisions[r.card.id];
          const variant = d?.variant ?? r.topVariant;
          const e = effective(r.card, variant);
          const cat = CATEGORY[r.category];
          return (
            <li
              key={r.card.id}
              ref={(el) => {
                rowRefs.current[i] = el;
              }}
              onClick={() => setSelected(i)}
              className={cx(
                "grid grid-cols-[64px_120px_1fr_300px_auto] items-center gap-5 rounded-2xl border bg-surface p-3 transition",
                i === selected ? "border-accent ring-2 ring-accent/40" : "border-line",
                d?.status === "nofue" && "opacity-50",
              )}
            >
              <div className="text-center">
                <div className="font-display text-3xl font-extrabold">{rank.get(r.card.id) ? `#${rank.get(r.card.id)}` : ""}</div>
                <div className="text-xs font-bold uppercase" style={{ color: cat.color }}>
                  {cat.label}
                </div>
              </div>
              <Photo card={r.card} collage={false} className="h-20 w-[120px] overflow-hidden rounded-xl" emojiSize="text-4xl" />
              <div className="min-w-0">
                <div className="truncate text-2xl font-bold">{r.card.name}</div>
                <div className="mt-0.5 text-base text-muted">
                  {e.price.label} · {minutesLabel(e.duration.minutes)}
                  {r.musts.length > 0 && <span className="ml-3 text-must">⭐ {r.musts.join(", ")}</span>}
                </div>
                {r.card.variants && r.card.variants.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {r.card.variants.map((v) => {
                      const count = r.variants.find((x) => x.id === v.id)?.count ?? 0;
                      const on = variant === v.id;
                      return (
                        <button
                          key={v.id}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            save(r, d?.status ?? "va", v.id);
                          }}
                          className={cx("rounded-full border px-3 py-1 text-sm font-semibold", on ? "border-accent bg-accent/25" : "border-line bg-surface-2 text-white/70")}
                        >
                          {v.label} · {count}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <AvatarStack names={r.likers} members={trip.members} />
                  <span className="font-display text-2xl font-extrabold tabular-nums">{r.score}</span>
                </div>
                <VoteBar r={r} members={cityVoters(trip, city).length} />
              </div>
              <div className="flex gap-2">
                {STATUS.map((s) => (
                  <button
                    key={s.id}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelected(i);
                      toggle(r, s.id);
                    }}
                    title={s.label}
                    className={cx("flex h-16 w-16 items-center justify-center rounded-2xl border-2 text-3xl transition", d?.status === s.id ? "scale-105" : "border-line bg-surface-2 opacity-60 hover:opacity-100")}
                    style={d?.status === s.id ? { borderColor: s.color, background: s.color + "33" } : undefined}
                  >
                    {s.emoji}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <Toast message={toast} onClose={() => setToast(null)} />
    </main>
  );
}
