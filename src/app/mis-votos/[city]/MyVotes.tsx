"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Photo } from "@/components/Photo";
import { Toast } from "@/components/Toast";
import { VariantSheet } from "@/components/VariantSheet";
import { useMember } from "@/lib/client";
import type { Card, CityId, Trip, VoteValue } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, VOTES, cx } from "@/lib/ui";
import { useVotes } from "@/lib/useVotes";

const ORDER: VoteValue[] = ["no", "igual", "si", "imperdible"];

export function MyVotes({ trip, city }: { trip: Trip; city: CityId }) {
  const member = useMember();
  const router = useRouter();
  const { cards, revealed, votes, vote, locked, canSwapMust, offline, error, clearError } = useVotes(member, city);
  const [sheet, setSheet] = useState<{ card: Card; value: VoteValue } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [filter, setFilter] = useState<VoteValue | "todas" | "sin">("todas");
  const limit = trip.settings.must_limit_per_city;
  const open = (cards || []).filter((c) => !locked(c.id)).length;
  const musts = Object.values(votes).filter((v) => v.value === "imperdible").length;

  useEffect(() => {
    if (member === null) router.replace("/");
  }, [member, router]);

  const list = useMemo(() => {
    const all = [...(cards || [])].sort((a, b) => a.name.localeCompare(b.name));
    if (filter === "todas") return all;
    if (filter === "sin") return all.filter((c) => !votes[c.id]);
    return all.filter((c) => votes[c.id]?.value === filter);
  }, [cards, votes, filter]);

  function choose(card: Card, value: VoteValue) {
    if (locked(card.id)) return;
    if (value === "imperdible" && votes[card.id]?.value !== "imperdible" && musts >= limit) {
      setToast(
        canSwapMust
          ? `Ya usaste tus ${limit} imperdibles. Sacale la estrella a otra primero.`
          : `Ya usaste tus ${limit} imperdibles y quedaron cerrados con el revelado. Si te gusta, dale Sí.`,
      );
      return;
    }
    if ((value === "si" || value === "imperdible") && card.variants?.length) {
      setSheet({ card, value });
      return;
    }
    vote(card.id, value, null);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-10">
      <PhoneHeader
        title={`Mis votos: ${CITY_FLAGS[city]} ${CITY_NAMES[city]}`}
        back="/"
        member={member}
        members={trip.members}
        right={offline ? <span className="rounded-full bg-no/20 px-2 py-0.5 text-[10px] text-no">Sin conexión</span> : null}
      />
      {revealed ? (
        <div className="mx-4 mb-3 rounded-2xl border border-accent/40 bg-accent/10 p-3 text-sm">
          {CITY_NAMES[city]} ya se reveló: {open ? "los votos de antes quedaron cerrados. Podés votar las cartas que te faltan y cambiar lo que votaste después." : "los votos quedaron cerrados."}{" "}
          <Link href={`/resultados/${city}`} className="font-bold underline">
            Ver resultados
          </Link>
        </div>
      ) : (
        <p className="px-4 pb-3 text-sm text-muted">
          Tocá otro botón para cambiar el voto. Imperdibles: ⭐ {musts} de {limit}.
        </p>
      )}
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-3">
        {(["todas", "sin", ...ORDER] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold", filter === f ? "bg-white text-black" : "bg-white/10")}
          >
            {f === "todas" ? "Todas" : f === "sin" ? "Sin votar" : `${VOTES[f].emoji} ${VOTES[f].short}`}
          </button>
        ))}
      </div>
      <ul className="space-y-2 px-4">
        {!cards && <li className="h-20 animate-pulse rounded-2xl bg-surface" />}
        {list.map((card) => {
          const v = votes[card.id];
          const variant = card.variants?.find((x) => x.id === v?.variant);
          return (
            <li key={card.id} className="flex gap-3 rounded-2xl border border-line bg-surface p-2.5">
              <Photo card={card} collage={false} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl" emojiSize="text-3xl" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{card.name}</div>
                <div className="truncate text-xs text-muted">
                  {variant ? variant.label : v?.value && (v.value === "si" || v.value === "imperdible") && card.variants?.length ? "Cualquier opción" : card.tagline}
                </div>
                <div className="mt-2 flex gap-1.5">
                  {ORDER.map((value) => (
                    <button
                      key={value}
                      disabled={locked(card.id)}
                      onClick={() => choose(card, value)}
                      aria-label={VOTES[value].label}
                      className={cx(
                        "flex h-9 flex-1 items-center justify-center rounded-lg border text-base transition",
                        v?.value === value ? "border-transparent text-black" : "border-line bg-surface-2",
                      )}
                      style={v?.value === value ? { background: VOTES[value].color } : { color: VOTES[value].color }}
                    >
                      {VOTES[value].emoji}
                    </button>
                  ))}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <VariantSheet
        card={sheet?.card ?? null}
        value={sheet?.value ?? null}
        current={sheet ? votes[sheet.card.id]?.variant : null}
        onCancel={() => setSheet(null)}
        onPick={(variant) => {
          vote(sheet!.card.id, sheet!.value, variant);
          setSheet(null);
        }}
      />
      <Toast
        message={toast ?? error}
        onClose={() => {
          setToast(null);
          clearError();
        }}
      />
    </main>
  );
}
