"use client";

import Link from "next/link";
import { useState } from "react";
import { AvatarStack } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Photo } from "@/components/Photo";
import { VoteBar } from "@/components/VoteBar";
import { useMember, usePolling } from "@/lib/client";
import { effective } from "@/lib/results";
import type { CardResult, CityId, Decision, Results, Trip } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, cx, minutesLabel, money, cityVoters } from "@/lib/ui";

const TABS = [
  { id: "ranking", label: "Matches" },
  { id: "quedo", label: "Lo que quedó" },
  { id: "subgrupos", label: "Subgrupos" },
  { id: "caprichos", label: "Caprichos" },
  { id: "cementerio", label: "Cementerio" },
  { id: "numeros", label: "Números" },
] as const;

const DECISION_LABEL = { va: "✅ Va", quizas: "🤔 Si da el tiempo", nofue: "❌ Ya fue" };

export function PhoneResults({ trip, city }: { trip: Trip; city: CityId }) {
  const member = useMember();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("ranking");
  const { data: results, error } = usePolling<Results>(`/api/results?city=${city}`, 0);
  const { data: dec } = usePolling<{ decisions: Record<string, Decision> }>(`/api/decisions?city=${city}`, 15000);
  const decisions = dec?.decisions ?? {};
  const members = trip.members;

  if (error?.status === 403) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col">
        <PhoneHeader title="Resultados" back="/" member={member} members={members} />
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <div className="text-6xl">🤫</div>
          <h2 className="mt-4 font-display text-3xl font-extrabold">Todavía no</h2>
          <p className="mt-2 text-muted">Los resultados de {CITY_NAMES[city]} se ven cuando se revelan en la tele.</p>
        </div>
      </main>
    );
  }

  const Row = ({ r, extra }: { r: CardResult; extra?: React.ReactNode }) => {
    const e = effective(r.card, r.topVariant);
    const d = decisions[r.card.id];
    return (
      <li className="rounded-2xl border border-line bg-surface p-3">
        <div className="flex gap-3">
          <Photo card={r.card} collage={false} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl" emojiSize="text-3xl" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-bold">{r.card.name}</span>
              {r.category === "total" && <span className="rounded bg-must px-1.5 text-[10px] font-black text-black">MATCH TOTAL</span>}
            </div>
            <div className="text-xs text-muted">
              {e.label ? `${e.label} · ` : ""}
              {e.price.label} · {minutesLabel(e.duration.minutes)}
            </div>
            {d && <div className="mt-0.5 text-xs font-semibold">{DECISION_LABEL[d.status]}</div>}
          </div>
          <div className="text-right font-display text-xl font-extrabold tabular-nums">{r.score}</div>
        </div>
        <div className="mt-2">
          <VoteBar r={r} members={cityVoters(trip, city).length} />
        </div>
        {r.musts.length > 0 && <div className="mt-1.5 text-xs text-must">⭐ Imperdible para {r.musts.join(", ")}</div>}
        {r.variants.some((v) => v.count) && (
          <div className="mt-1 text-xs text-muted">{r.variants.filter((v) => v.count).map((v) => `${v.label}: ${v.count}`).join(" · ")}</div>
        )}
        {extra}
      </li>
    );
  };

  const quedo = results ? results.cards.filter((r) => decisions[r.card.id]) : [];

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-10">
      <PhoneHeader title={`Resultados: ${CITY_FLAGS[city]} ${CITY_NAMES[city]}`} back="/" member={member} members={members} />
      <div className="no-scrollbar sticky top-0 z-20 flex gap-2 overflow-x-auto bg-bg px-4 py-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold", tab === t.id ? "bg-white text-black" : "bg-white/10")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!results && <div className="mx-4 mt-3 h-40 animate-pulse rounded-2xl bg-surface" />}
      {results && (
        <div className="px-4 pt-2">
          {tab === "ranking" && (
            <ol className="space-y-2">
              {results.matches.length === 0 && <Empty text="No hubo ningún match." />}
              {results.matches.map((r, i) => (
                <div key={r.card.id} className="flex gap-2">
                  <span className="w-6 pt-3 text-right font-display font-bold text-muted">{i + 1}</span>
                  <div className="flex-1">
                    <Row r={r} />
                  </div>
                </div>
              ))}
            </ol>
          )}
          {tab === "quedo" && (
            <ul className="space-y-2">
              {quedo.length === 0 && <Empty text="Todavía no se decidió nada en la mesa." />}
              {(["va", "quizas", "nofue"] as const).map((s) => {
                const items = quedo.filter((r) => decisions[r.card.id].status === s);
                if (!items.length) return null;
                return (
                  <div key={s}>
                    <h3 className="mb-2 mt-4 font-display text-lg font-bold">{DECISION_LABEL[s]}</h3>
                    <ul className="space-y-2">
                      {items.map((r) => {
                        const variant = r.card.variants?.find((v) => v.id === decisions[r.card.id].variant);
                        return (
                          <li key={r.card.id} className="flex items-center gap-3 rounded-xl bg-surface p-2">
                            <Photo card={r.card} collage={false} className="h-10 w-10 shrink-0 overflow-hidden rounded-lg" emojiSize="text-xl" />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold">{r.card.name}</div>
                              {variant && <div className="truncate text-xs text-muted">{variant.label}</div>}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </ul>
          )}
          {tab === "subgrupos" && (
            <ul className="space-y-2">
              {results.subgrupos.length === 0 && <Empty text="No hubo planes para subgrupo." />}
              {results.subgrupos.map((r) => (
                <Row key={r.card.id} r={r} extra={<div className="mt-2 flex items-center gap-2 text-xs text-muted"><AvatarStack names={r.likers} members={members} /> {r.likers.join(", ")}</div>} />
              ))}
            </ul>
          )}
          {tab === "caprichos" && (
            <ul className="space-y-2">
              {results.caprichos.length === 0 && <Empty text="Nadie tuvo caprichos." />}
              {results.caprichos.map((r) => (
                <Row key={r.card.id} r={r} extra={<div className="mt-1 text-sm font-semibold text-[#c084fc]">El capricho de {r.musts.join(" y ")}</div>} />
              ))}
            </ul>
          )}
          {tab === "cementerio" && (
            <ul className="grid grid-cols-2 gap-2">
              {results.cementerio.length === 0 && <Empty text="El cementerio está vacío." />}
              {results.cementerio.map((r) => (
                <li key={r.card.id} className="overflow-hidden rounded-xl border border-line bg-surface">
                  <Photo card={r.card} collage={false} gray className="h-20 w-full" emojiSize="text-3xl" />
                  <div className="p-2 text-sm font-semibold leading-tight">🪦 {r.card.name}</div>
                </li>
              ))}
            </ul>
          )}
          {tab === "numeros" && <Numbers results={results} members={cityVoters(trip, city)} />}
          <Link href={`/itinerario/${city}`} className="mt-6 block rounded-2xl bg-accent py-3 text-center font-bold">
            🗓️ Generar itinerario
          </Link>
          <Link href={`/mapa/${city}`} className="mt-2 block rounded-2xl bg-white/10 py-3 text-center font-semibold">
            Ver en el mapa
          </Link>
        </div>
      )}
    </main>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-muted">{text}</p>;
}

function Numbers({ results, members }: { results: Results; members: string[] }) {
  const n = results.numbers;
  const hours = Math.round(n.matchMinutes / 6) / 10;
  return (
    <div className="space-y-3">
      <Stat label="Votos en total" value={`${results.totalVotes}`} sub={`${results.likePct}% fueron likes`} />
      <Stat label="Si hacemos todos los matches" value={money(n.cost, results.currency)} sub={`por persona, en ${n.matches} actividades`} />
      <Stat label="Horas" value={`${hours} h de ${n.availableHours} h`} sub={`Tenemos ${n.availableHours} h en ${results.cityName} y los matches suman ${hours} h`} />
      {results.affinity.best && (
        <Stat label="Almas gemelas" value={`${results.affinity.best.a} y ${results.affinity.best.b}`} sub={`Coincidieron ${Math.round(results.affinity.best.sim * 100)}%`} />
      )}
      {results.affinity.worst && (
        <Stat label="Polos opuestos" value={`${results.affinity.worst.a} y ${results.affinity.worst.b}`} sub={`Coincidieron ${Math.round(results.affinity.worst.sim * 100)}%`} />
      )}
      <p className="pt-2 text-center text-xs text-muted">{members.length} votantes</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="text-xs font-bold uppercase tracking-widest text-muted">{label}</div>
      <div className="mt-1 font-display text-3xl font-extrabold">{value}</div>
      <div className="text-sm text-muted">{sub}</div>
    </div>
  );
}

