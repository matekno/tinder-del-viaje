"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJSON } from "./client";
import type { Card, CityId, VoteValue } from "./types";

export type LocalVote = { value: VoteValue; variant: string | null; updated_at: string };
type Op = { kind: "vote" | "delete"; cardId: string; value?: VoteValue; variant?: string | null; prev: LocalVote | undefined };

// Votos propios con guardado optimista: se guardan uno por uno y, si se corta internet, se reintenta solo.
export function useVotes(member: string | null | undefined, city: CityId) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [revealedAt, setRevealedAt] = useState<string | null>(null);
  const [votes, setVotes] = useState<Record<string, LocalVote>>({});
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queue = useRef<Op[]>([]);
  const flushing = useRef(false);
  const votesRef = useRef(votes);
  const revealedRef = useRef(revealed);
  useEffect(() => {
    revealedRef.current = revealed;
  }, [revealed]);
  useEffect(() => {
    votesRef.current = votes;
  }, [votes]);

  useEffect(() => {
    if (!member) return;
    let alive = true;
    Promise.all([
      getJSON<{ revealed: boolean; revealed_at: string | null; cards: Card[] }>(`/api/cards?city=${city}`),
      getJSON<{ votes: Record<string, LocalVote> }>(`/api/my-votes?member=${encodeURIComponent(member)}&city=${city}`),
    ])
      .then(([c, v]) => {
        if (!alive) return;
        setCards(c.cards);
        setRevealed(c.revealed);
        setRevealedAt(c.revealed_at);
        setVotes(v.votes);
      })
      .catch(() => alive && setError("No pude cargar las cartas. Revisá la conexión y recargá."));
    return () => {
      alive = false;
    };
  }, [member, city]);

  // Si alguien suma una carta mientras votás, aparece sola al final (y si se revela, se cierra la votación).
  useEffect(() => {
    if (!member) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      getJSON<{ revealed: boolean; revealed_at: string | null; cards: Card[] }>(`/api/cards?city=${city}`)
        .then((c) => {
          setCards((prev) => (prev && JSON.stringify(prev) === JSON.stringify(c.cards) ? prev : c.cards));
          setRevealed(c.revealed);
          setRevealedAt(c.revealed_at);
        })
        .catch(() => {});
    };
    const timer = setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [member, city]);

  const retry = useRef<() => void>(() => {});
  const flush = useCallback(async () => {
    if (flushing.current || !member) return;
    flushing.current = true;
    while (queue.current.length) {
      const op = queue.current[0];
      try {
        const res = await fetch("/api/votes", {
          method: op.kind === "vote" ? "POST" : "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ member, cardId: op.cardId, value: op.value, variant: op.variant }),
        });
        queue.current.shift();
        setOffline(false);
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error || "No se pudo guardar el voto.");
          if (res.status === 409 && String(data.error || "").includes("reveló") && !revealedRef.current) setRevealed(true);
          setVotes((all) => {
            const next = { ...all };
            if (op.prev) next[op.cardId] = op.prev;
            else delete next[op.cardId];
            return next;
          });
        }
      } catch {
        setOffline(true);
        flushing.current = false;
        setTimeout(() => retry.current(), 3000);
        return;
      }
    }
    flushing.current = false;
  }, [member]);
  useEffect(() => {
    retry.current = flush;
  }, [flush]);

  const vote = useCallback(
    (cardId: string, value: VoteValue, variant: string | null) => {
      queue.current.push({ kind: "vote", cardId, value, variant, prev: votesRef.current[cardId] });
      const next = { ...votesRef.current, [cardId]: { value, variant, updated_at: new Date().toISOString() } };
      votesRef.current = next;
      setVotes(next);
      setTimeout(flush, 0);
    },
    [flush],
  );

  const remove = useCallback(
    (cardId: string) => {
      queue.current.push({ kind: "delete", cardId, prev: votesRef.current[cardId] });
      const next = { ...votesRef.current };
      delete next[cardId];
      votesRef.current = next;
      setVotes(next);
      setTimeout(flush, 0);
    },
    [flush],
  );

  // Cerrado: la ciudad ya se reveló y ese voto es de antes. Lo que no votaste (o votaste después) sigue abierto.
  const locked = useCallback(
    (cardId: string) => {
      const v = votes[cardId];
      return revealed && !!v && (!revealedAt || v.updated_at < revealedAt);
    },
    [votes, revealed, revealedAt],
  );

  // Si queda algún imperdible que se pueda cambiar (los de antes del revelado ya no).
  const canSwapMust = Object.entries(votes).some(([id, v]) => v.value === "imperdible" && !locked(id));

  return { cards, revealed, votes, vote, remove, locked, canSwapMust, offline, error, clearError: () => setError(null) };
}
