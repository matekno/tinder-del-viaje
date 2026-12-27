"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { animate, motion, useMotionValue, useTransform, type MotionValue, type PanInfo } from "framer-motion";
import { CardBack, CardFront } from "@/components/CardFace";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Toast } from "@/components/Toast";
import { VariantSheet } from "@/components/VariantSheet";
import { useMember } from "@/lib/client";
import type { Card, CityId, Trip, VoteValue } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, VOTES, cx, shuffled, nextCity, canVote } from "@/lib/ui";
import { useVotes } from "@/lib/useVotes";

type Dir = "left" | "right" | "up" | "down";
type Zones = Trip["zones"];
type TopHandle = { fly: (dir: Dir) => Promise<void>; bounce: () => void };

const DIR_VALUE: Record<Dir, VoteValue> = { left: "no", right: "si", up: "imperdible", down: "igual" };

function TopCard(props: {
  card: Card;
  zones: Zones;
  flipped: boolean;
  onFlip: () => void;
  onIntent: (dir: Dir) => void;
  handle: Ref<TopHandle>;
}) {
  const { card, zones, flipped, onFlip, onIntent, handle } = props;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-16, 0, 16]);
  const yes = useTransform(x, [20, 110], [0, 1]);
  const no = useTransform(x, [-110, -20], [1, 0]);
  const must = useTransform(y, [-110, -20], [1, 0]);
  const meh = useTransform(y, [20, 110], [0, 1]);
  const dragged = useRef(false);

  useImperativeHandle(handle, () => ({
    fly: async (dir) => {
      const w = window.innerWidth * 1.4;
      const h = window.innerHeight * 1.2;
      animate(x, dir === "left" ? -w : dir === "right" ? w : x.get(), { duration: 0.3, ease: "easeIn" });
      animate(y, dir === "up" ? -h : dir === "down" ? h : y.get(), { duration: 0.3, ease: "easeIn" });
      await new Promise((resolve) => setTimeout(resolve, 300));
    },
    bounce: () => {
      animate(x, 0, { type: "spring", stiffness: 420, damping: 20 });
      animate(y, 0, { type: "spring", stiffness: 420, damping: 20 });
    },
  }));

  function onDragEnd(_: unknown, info: PanInfo) {
    const { offset: o, velocity: v } = info;
    const horizontal = Math.abs(o.x) + Math.abs(v.x) / 8 >= Math.abs(o.y) + Math.abs(v.y) / 8;
    if (horizontal && (o.x > 100 || v.x > 700)) return onIntent("right");
    if (horizontal && (o.x < -100 || v.x < -700)) return onIntent("left");
    if (!horizontal && (o.y < -100 || v.y < -700)) return onIntent("up");
    if (!horizontal && (o.y > 100 || v.y > 700)) return onIntent("down");
    animate(x, 0, { type: "spring", stiffness: 420, damping: 24 });
    animate(y, 0, { type: "spring", stiffness: 420, damping: 24 });
  }

  return (
    <motion.div
      className="absolute inset-0"
      style={{ x, y, rotate, touchAction: flipped ? "pan-y" : "none" }}
      drag={!flipped}
      dragMomentum={false}
      dragElastic={0.9}
      onPointerDown={() => (dragged.current = false)}
      onDragStart={() => (dragged.current = true)}
      onDragEnd={onDragEnd}
      onTap={() => {
        if (dragged.current) return;
        onFlip();
      }}
      initial={{ scale: 0.96 }}
      animate={{ scale: 1 }}
    >
      <motion.div
        className="relative h-full w-full"
        style={{ transformStyle: "preserve-3d" }}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={{ duration: 0.45 }}
      >
        <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}>
          <CardFront card={card} zones={zones} />
          <Stamp opacity={yes} className="left-5 top-8 -rotate-12 border-si text-si">SÍ</Stamp>
          <Stamp opacity={no} className="right-5 top-8 rotate-12 border-no text-no">NO</Stamp>
          <Stamp opacity={must} className="left-1/2 top-1/3 -translate-x-1/2 border-must text-must">⭐ IMPERDIBLE</Stamp>
          <Stamp opacity={meh} className="left-1/2 top-10 -translate-x-1/2 border-igual text-igual">😐 ME DA IGUAL</Stamp>
        </div>
        <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
          <CardBack card={card} zones={zones} />
        </div>
      </motion.div>
    </motion.div>
  );
}

function Stamp({ opacity, className, children }: { opacity: MotionValue<number>; className: string; children: React.ReactNode }) {
  return (
    <motion.div
      style={{ opacity }}
      className={cx("pointer-events-none absolute whitespace-nowrap rounded-xl border-4 bg-black/30 px-3 py-1 font-display text-3xl font-black tracking-wider", className)}
    >
      {children}
    </motion.div>
  );
}

function RoundButton(props: { label: string; color: string; size: "sm" | "md" | "lg"; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  const { label, color, size, onClick, disabled, children } = props;
  const dims = size === "lg" ? "h-[62px] w-[62px] text-[28px]" : size === "md" ? "h-[52px] w-[52px] text-2xl" : "h-11 w-11 text-lg";
  return (
    <div className="flex flex-col items-center gap-1">
      <motion.button
        whileTap={{ scale: 0.88 }}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={cx("relative flex items-center justify-center rounded-full border-2 bg-surface shadow-lg disabled:opacity-30", dims)}
        style={{ borderColor: color, color }}
      >
        {children}
      </motion.button>
      <span className="text-[10px] font-semibold text-muted">{label}</span>
    </div>
  );
}

export function SwipeDeck({ trip, city }: { trip: Trip; city: CityId }) {
  const member = useMember();
  const router = useRouter();
  const { cards, revealed, votes, vote, remove, locked, canSwapMust, offline, error, clearError } = useVotes(member, city);
  const [forcedTop, setForcedTop] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [sheet, setSheet] = useState<{ card: Card; value: VoteValue; dir: Dir } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const busy = useRef(false);
  const top = useRef<TopHandle>(null);

  useEffect(() => {
    if (member === null || (member && !canVote(trip, member, city))) router.replace("/");
  }, [member, router, trip, city]);

  // El mazo se mezcla distinto para cada uno; las cartas agregadas desde la app van al final, en el orden en que se sumaron.
  const order = useMemo(
    () => (cards && member ? [...shuffled(cards.filter((c) => !c.custom), `${member}:${city}`), ...cards.filter((c) => c.custom)] : []),
    [cards, member, city],
  );
  const pending = order.filter((c) => !votes[c.id]);
  const current = order.find((c) => c.id === forcedTop && !votes[c.id]) || pending[0] || null;
  const next = pending.find((c) => c.id !== current?.id) || null;
  const total = order.length;
  const done = total - pending.length;
  const limit = trip.settings.must_limit_per_city;
  const mustsUsed = Object.values(votes).filter((v) => v.value === "imperdible").length;
  const lastVoted = Object.entries(votes).sort((a, b) => a[1].updated_at.localeCompare(b[1].updated_at)).at(-1)?.[0];
  const other: CityId = nextCity(trip, city, member);

  const finish = useCallback(
    async (card: Card, dir: Dir, value: VoteValue, variant: string | null) => {
      busy.current = true;
      await top.current?.fly(dir);
      vote(card.id, value, variant);
      setForcedTop(null);
      setFlipped(false);
      busy.current = false;
    },
    [vote],
  );

  const intent = useCallback(
    (dir: Dir) => {
      if (!current || busy.current || sheet) return;
      const value = DIR_VALUE[dir];
      if (value === "imperdible" && mustsUsed >= limit) {
        top.current?.bounce();
        setToast(
          canSwapMust
            ? `Ya usaste tus ${limit} imperdibles de ${CITY_NAMES[city]}. Podés cambiar uno desde Mis votos.`
            : `Ya usaste tus ${limit} imperdibles de ${CITY_NAMES[city]} y quedaron cerrados con el revelado. Si te gusta, dale Sí.`,
        );
        return;
      }
      if ((value === "si" || value === "imperdible") && current.variants?.length) {
        top.current?.bounce();
        setSheet({ card: current, value, dir });
        return;
      }
      finish(current, dir, value, null);
    },
    [current, sheet, mustsUsed, limit, city, finish, canSwapMust],
  );

  // Revelada la ciudad, solo se deshace un voto hecho después (los de antes quedaron cerrados).
  const canUndo = !!lastVoted && !locked(lastVoted);
  function undo() {
    if (!lastVoted || !canUndo || busy.current) return;
    remove(lastVoted);
    setForcedTop(lastVoted);
    setFlipped(false);
  }

  useEffect(() => {
    const keys: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    const onKey = (e: KeyboardEvent) => {
      if (keys[e.key]) {
        e.preventDefault();
        intent(keys[e.key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [intent]);

  const header = (
    <PhoneHeader
      title={`${CITY_FLAGS[city]} ${CITY_NAMES[city]}`}
      back="/"
      member={member}
      members={trip.members}
      right={
        <span className="flex items-center gap-2 text-sm font-semibold tabular-nums text-muted">
          {offline && <span className="rounded-full bg-no/20 px-2 py-0.5 text-[10px] text-no">Sin conexión: reintentando</span>}
          {total > 0 && `${done}/${total}`}
        </span>
      }
    />
  );

  // Revelada: si quedan cartas sin votar (las que se sumaron después), se votan igual; si no, se cierra.
  if (revealed && cards && !pending.length) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col">
        {header}
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <div className="text-6xl">{canUndo ? "🎉" : "🔓"}</div>
          <h2 className="mt-4 font-display text-3xl font-extrabold">{canUndo ? `¡Listo ${CITY_NAMES[city]}!` : `${CITY_NAMES[city]} ya se reveló`}</h2>
          <p className="mt-2 text-muted">{canUndo ? "No te queda ninguna sin votar. Los votos que hiciste después del revelado todavía se pueden cambiar." : "Los votos quedaron cerrados."}</p>
          <Link href={`/resultados/${city}`} className="mt-6 w-full rounded-2xl bg-accent py-3 font-bold">
            Ver resultados
          </Link>
          <Link href={`/mis-votos/${city}`} className="mt-3 w-full rounded-2xl bg-white/10 py-3 font-bold">
            {canUndo ? "Revisar mis votos" : "Ver mis votos"}
          </Link>
          {canUndo && (
            <button onClick={undo} className="mt-5 text-sm font-semibold text-accent">
              ↩ Deshacer el último voto
            </button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 mx-auto flex max-w-md flex-col overflow-hidden">
      {header}
      {revealed && (
        <p className="mx-4 mb-2 shrink-0 rounded-xl bg-accent/10 px-3 py-2 text-center text-xs text-accent">
          {CITY_NAMES[city]} ya se reveló: te {pending.length === 1 ? "queda 1 carta" : `quedan ${pending.length} cartas`} sin votar. Los votos de antes no se cambian.
        </p>
      )}
      <div className="mx-4 h-1.5 shrink-0 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: total ? `${(done / total) * 100}%` : 0 }} />
      </div>

      <div className="relative min-h-0 flex-1" style={{ perspective: 1400 }}>
        <div className="absolute inset-x-4 bottom-2 top-3">
          {!cards && <div className="h-full w-full animate-pulse rounded-3xl bg-surface" />}
          {cards && !current && (
            <div className="flex h-full flex-col items-center justify-center rounded-3xl border border-line bg-surface px-6 text-center">
              <div className="text-6xl">🎉</div>
              <h2 className="mt-4 font-display text-4xl font-extrabold">¡Listo {CITY_NAMES[city]}!</h2>
              <p className="mt-2 text-muted">Votaste las {total} cartas. Hasta que se revele podés cambiar cualquier voto.</p>
              <Link href={`/mis-votos/${city}`} className="mt-6 w-full rounded-2xl bg-white/10 py-3 font-bold">
                Revisar mis votos
              </Link>
              <Link href={`/votar/${other}`} className="mt-3 w-full rounded-2xl bg-accent py-3 font-bold">
                Ir a {CITY_NAMES[other]}
              </Link>
              <Link href={`/agregar/${city}`} className="mt-5 text-sm font-semibold text-accent">
                ＋ ¿Falta algo? Agregá una carta
              </Link>
            </div>
          )}
          {next && (
            <div className="pointer-events-none absolute inset-0 translate-y-3 scale-[0.94] opacity-60">
              <CardFront card={next} zones={trip.zones} />
            </div>
          )}
          {current && (
            <TopCard
              key={current.id}
              card={current}
              zones={trip.zones}
              flipped={flipped}
              onFlip={() => setFlipped((f) => !f)}
              onIntent={intent}
              handle={top}
            />
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-start justify-center gap-3 px-2 pt-2" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 14px)" }}>
        <RoundButton label="Deshacer" color="#a39cb1" size="sm" onClick={undo} disabled={!canUndo}>
          ↩
        </RoundButton>
        <RoundButton label="No" color={VOTES.no.color} size="lg" onClick={() => intent("left")} disabled={!current}>
          ✕
        </RoundButton>
        <RoundButton label="Me da igual" color={VOTES.igual.color} size="md" onClick={() => intent("down")} disabled={!current}>
          😐
        </RoundButton>
        <RoundButton label="Sí" color={VOTES.si.color} size="lg" onClick={() => intent("right")} disabled={!current}>
          ♥
        </RoundButton>
        <RoundButton label={`Imperdible ${mustsUsed}/${limit}`} color={VOTES.imperdible.color} size="lg" onClick={() => intent("up")} disabled={!current}>
          ⭐
        </RoundButton>
      </div>

      <VariantSheet
        card={sheet?.card ?? null}
        value={sheet?.value ?? null}
        onCancel={() => setSheet(null)}
        onPick={(variant) => {
          const s = sheet!;
          setSheet(null);
          finish(s.card, s.dir, s.value, variant);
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
