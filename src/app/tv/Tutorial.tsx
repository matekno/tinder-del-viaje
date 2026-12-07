"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { CardBack, CardFront } from "@/components/CardFace";
import { Qr } from "@/components/tv/Qr";
import { SlideDeck, stop } from "@/components/tv/SlideDeck";
import { cardFromExtra } from "@/lib/extra";
import type { Trip } from "@/lib/types";
import { CATEGORY, VOTES, cx, minutesLabel } from "@/lib/ui";
import type { Samples } from "./TvHome";

function useStep(n: number, ms: number) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStep((s) => (s + 1) % n), ms);
    return () => clearInterval(id);
  }, [n, ms]);
  return step;
}

function Phone({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cx("relative h-[820px] w-[410px] shrink-0 rounded-[64px] border-[12px] border-[#2a2533] bg-bg p-3 shadow-[0_40px_120px_rgba(0,0,0,0.6)]", className)}>
      <div className="absolute left-1/2 top-3 z-20 h-7 w-32 -translate-x-1/2 rounded-full bg-[#2a2533]" />
      <div className="relative h-full w-full overflow-hidden rounded-[48px]">{children}</div>
    </div>
  );
}

function Title({ kicker, children, sub }: { kicker?: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      {kicker && <div className="text-[30px] font-bold uppercase tracking-[0.25em] text-accent">{kicker}</div>}
      <h1 className="mt-3 font-display text-[104px] font-extrabold leading-[0.95] tracking-tight">{children}</h1>
      {sub && <div className="mt-8 max-w-[900px] text-[40px] leading-snug text-white/75">{sub}</div>}
    </div>
  );
}

function Split({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-between gap-20 px-[140px]">
      <div className="flex-1">{left}</div>
      <div className="flex shrink-0 items-center justify-center">{right}</div>
    </div>
  );
}

const DIRS = [
  { value: "si", x: 360, y: 0, rotate: 18 },
  { value: "no", x: -360, y: 0, rotate: -18 },
  { value: "imperdible", x: 0, y: -700, rotate: 0 },
  { value: "igual", x: 0, y: 700, rotate: 0 },
] as const;

function SwipeSlide({ trip, samples }: { trip: Trip; samples: Samples }) {
  const step = useStep(4, 1900);
  const d = DIRS[step];
  const points = trip.settings.vote_values;
  const legend = [
    { value: "no", arrow: "←", gesture: "a la izquierda" },
    { value: "igual", arrow: "↓", gesture: "para abajo" },
    { value: "si", arrow: "→", gesture: "a la derecha" },
    { value: "imperdible", arrow: "↑", gesture: "para arriba" },
  ] as const;
  return (
    <Split
      left={
        <div>
          <Title kicker="Paso 2">Swipeá cada carta</Title>
          <div className="mt-12 space-y-5">
            {legend.map((l) => (
              <div
                key={l.value}
                className={cx("flex items-center gap-6 rounded-3xl border-2 px-7 py-5 transition-all duration-300", d.value === l.value ? "scale-105 bg-white/10" : "border-transparent opacity-60")}
                style={{ borderColor: d.value === l.value ? VOTES[l.value].color : "transparent" }}
              >
                <span className="w-16 text-center text-[56px]" style={{ color: VOTES[l.value].color }}>
                  {VOTES[l.value].emoji}
                </span>
                <span className="flex-1 text-[42px] font-bold">
                  {VOTES[l.value].label} <span className="text-white/50">{l.arrow} {l.gesture}</span>
                </span>
                <span className="text-[36px] font-bold tabular-nums text-white/60">
                  {points[l.value] > 0 ? "+" : ""}
                  {points[l.value]}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-8 text-[32px] text-white/60">Abajo también hay botones, por si no te sale el swipe.</p>
        </div>
      }
      right={
        <Phone>
          <div className="absolute inset-0 p-2">
            <div className="absolute inset-2 scale-95 opacity-50">
              <CardFront card={samples.flip} zones={trip.zones} />
            </div>
            <AnimatePresence>
              <motion.div
                key={step}
                className="absolute inset-2"
                initial={{ x: 0, y: 0, rotate: 0, opacity: 0, scale: 0.92 }}
                animate={{ x: [0, 0, d.x], y: [0, 0, d.y], rotate: [0, 0, d.rotate], opacity: [0, 1, 1], scale: [0.92, 1, 1] }}
                transition={{ duration: 1.6, times: [0, 0.35, 1], ease: "easeInOut" }}
              >
                <CardFront card={samples.swipe} zones={trip.zones} />
                <motion.div
                  className="absolute left-1/2 top-1/3 -translate-x-1/2 whitespace-nowrap rounded-xl border-4 bg-black/40 px-4 py-1 font-display text-4xl font-black"
                  style={{ borderColor: VOTES[d.value].color, color: VOTES[d.value].color }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0, 1] }}
                  transition={{ duration: 1.2, times: [0, 0.5, 1] }}
                >
                  {VOTES[d.value].emoji} {VOTES[d.value].short.toUpperCase()}
                </motion.div>
              </motion.div>
            </AnimatePresence>
          </div>
        </Phone>
      }
    />
  );
}

function VariantsSlide({ trip, samples }: { trip: Trip; samples: Samples }) {
  const step = useStep(4, 1500);
  const card = samples.variants;
  return (
    <Split
      left={
        <Title kicker="Paso 4" sub={<>El swipe vota el lugar. Si le das <b className="text-si">Sí</b> o <b className="text-must">Imperdible</b>, elegís cómo: verla de afuera, entrar, subir. Las cartas con opciones tienen el cartel naranja.</>}>
          Algunas cartas tienen opciones
        </Title>
      }
      right={
        <Phone>
          <div className="absolute inset-2">
            <CardFront card={card} zones={trip.zones} />
          </div>
          <motion.div
            className="absolute inset-x-0 bottom-0 z-10 rounded-t-[36px] border-t border-line bg-surface p-6 pb-8"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            transition={{ delay: 0.6, type: "spring", damping: 26 }}
          >
            <div className="text-sm font-semibold text-si">♥ Sí</div>
            <div className="mt-1 font-display text-2xl font-extrabold leading-tight">¿Cómo querés hacer {card.name}?</div>
            <div className="mt-3 space-y-2">
              {card.variants?.map((v, i) => (
                <div key={v.id} className={cx("rounded-2xl border p-3 transition-all duration-300", step === i + 1 ? "scale-[1.03] border-accent bg-accent/20" : "border-line bg-surface-2")}>
                  <div className="text-base font-bold leading-tight">{v.label}</div>
                  <div className="text-sm text-muted">
                    {v.price.label} · {minutesLabel(v.duration.minutes)}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </Phone>
      }
    />
  );
}

function FlipSlide({ trip, samples }: { trip: Trip; samples: Samples }) {
  const step = useStep(2, 2600);
  return (
    <Split
      left={
        <Title kicker="Paso 5" sub="Atrás está la descripción, las paradas, los horarios, si hay que reservar y la web oficial.">
          Tocá la carta para darla vuelta
        </Title>
      }
      right={
        <Phone>
          <div className="absolute inset-2" style={{ perspective: 1400 }}>
            <motion.div className="relative h-full w-full" style={{ transformStyle: "preserve-3d" }} animate={{ rotateY: step ? 180 : 0 }} transition={{ duration: 0.6 }}>
              <div className="absolute inset-0" style={{ backfaceVisibility: "hidden" }}>
                <CardFront card={samples.flip} zones={trip.zones} />
              </div>
              <div className="absolute inset-0 overflow-hidden rounded-3xl" style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
                <CardBack card={samples.flip} zones={trip.zones} />
              </div>
            </motion.div>
          </div>
        </Phone>
      }
    />
  );
}

function MustsSlide({ trip }: { trip: Trip }) {
  const step = useStep(4, 900);
  const limit = trip.settings.must_limit_per_city;
  return (
    <Split
      left={
        <Title kicker="Paso 3" sub="Usalos para lo que de verdad no te querés perder. Si ya usaste los 3, la carta rebota. Para cambiar uno, andá a Mis votos.">
          Solo {limit} imperdibles por ciudad
        </Title>
      }
      right={
        <div className="flex flex-col items-center gap-10">
          <div className="flex gap-6">
            {Array.from({ length: limit }).map((_, i) => (
              <motion.span key={i} className="text-[180px]" animate={{ scale: step > i ? 1 : 0.6, opacity: step > i ? 1 : 0.25 }}>
                ⭐
              </motion.span>
            ))}
          </div>
          <div className="rounded-full border-4 border-must px-10 py-3 font-display text-[72px] font-black tabular-nums text-must">
            {Math.min(step, limit)}/{limit}
          </div>
        </div>
      }
    />
  );
}

export function Tutorial({ trip, samples, onEnd }: { trip: Trip; samples: Samples; onEnd: () => void }) {
  const sampleExtra = cardFromExtra(
    "ejemplo",
    "londres",
    "GBP",
    {
      name: "Pub con música en vivo",
      description: "Pintas y una banda tocando en un pub viejo del Soho. Para cerrar algún día.",
      category: "noche",
      zone: "west-end",
      priceKind: "monto",
      amount: 8,
      duration: "corta",
      link: "",
    },
    [0, 0],
  );
  const slides = [
    <div key="portada" className="relative flex h-full items-center justify-between px-[140px]">
      <div className="absolute inset-0 -z-0 opacity-30" style={{ background: "radial-gradient(circle at 20% 30%, #ff6b3d55, transparent 50%), radial-gradient(circle at 80% 80%, #7c3aed55, transparent 50%)" }} />
      <div className="relative">
        <div className="text-[34px] font-bold uppercase tracking-[0.35em] text-accent">{trip.name}</div>
        <h1 className="mt-4 font-display text-[170px] font-extrabold leading-[0.88] tracking-tight">
          El Tinder
          <br />
          del viaje
        </h1>
        <p className="mt-10 text-[46px] text-white/75">🇬🇧 Londres, Liverpool, 🇫🇷 París, 🇩🇪 Berlín, 🇨🇿 Praga y 🇭🇺 Budapest: votamos qué hacemos.</p>
      </div>
      <div className="relative" onClick={stop}>
        <Qr size={380} />
        <p className="mt-4 text-center text-[30px] text-white/60">Entrá desde el celu</p>
      </div>
    </div>,

    <Split
      key="quien"
      left={
        <Title kicker="Paso 1" sub="Abrí el link y tocá tu nombre. Si estás en el celu de otro, se cambia desde el menú de arriba.">
          Elegí quién sos
        </Title>
      }
      right={
        <Phone>
          <div className="p-6 pt-16">
            <div className="font-display text-4xl font-extrabold">¿Quién sos?</div>
            <div className="mt-6 grid grid-cols-2 gap-3">
              {trip.members.map((m, i) => (
                <motion.div
                  key={m}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.15 * i }}
                  className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-3 text-lg font-bold last:col-span-2"
                >
                  <Avatar name={m} members={trip.members} size="sm" />
                  {m}
                </motion.div>
              ))}
            </div>
          </div>
        </Phone>
      }
    />,

    <SwipeSlide key="swipe" trip={trip} samples={samples} />,
    <MustsSlide key="musts" trip={trip} />,
    <VariantsSlide key="variantes" trip={trip} samples={samples} />,
    <FlipSlide key="flip" trip={trip} samples={samples} />,

    <Split
      key="deshacer"
      left={
        <Title kicker="Paso 6" sub="El botón ↩ vuelve a la carta anterior. En Mis votos cambiás cualquier voto (y la opción) hasta que se revele la ciudad.">
          ¿Te equivocaste?
        </Title>
      }
      right={<div className="text-[320px] leading-none">↩️</div>}
    />,

    <Split
      key="agregar"
      left={
        <Title kicker="Paso 7" sub="Desde el inicio, en Agregar una carta: nombre, qué es, descripción, zona, precio y duración. Aparece al final de la pila de todos y no dice quién la sumó.">
          ¿Falta algo? Agregalo
        </Title>
      }
      right={
        <Phone>
          <div className="absolute inset-2">
            <CardFront card={sampleExtra} zones={trip.zones} />
          </div>
        </Phone>
      }
    />,

    <Split
      key="secreto"
      left={
        <Title kicker="La regla de oro" sub="Mientras votamos, la tele solo muestra cuántas cartas va cada uno. Nadie ve quién votó qué hasta que revelamos la ciudad.">
          Nadie ve nada hasta el final
        </Title>
      }
      right={<div className="text-[320px] leading-none">🤫</div>}
    />,

    <div key="cuenta" className="flex h-full flex-col justify-center px-[140px]">
      <Title kicker="Cómo se cuenta">Después, en la tele</Title>
      <div className="mt-14 grid grid-cols-5 gap-6">
        {[
          { c: "total", rule: "Todos los que votan le dieron like", emoji: "🎉" },
          { c: "match", rule: `${trip.settings.match_min_likes} likes o más`, emoji: "💚" },
          { c: "subgrupo", rule: "2 o 3 likes", emoji: "👯" },
          { c: "capricho", rule: "Solo la quiso quien la puso imperdible", emoji: "💜" },
          { c: "descartada", rule: "Nadie la quiso", emoji: "🪦" },
        ].map((x) => (
          <div key={x.c} className="rounded-3xl border-2 bg-surface p-7" style={{ borderColor: CATEGORY[x.c as keyof typeof CATEGORY].color }}>
            <div className="text-[64px]">{x.emoji}</div>
            <div className="mt-3 font-display text-[40px] font-extrabold leading-tight">{CATEGORY[x.c as keyof typeof CATEGORY].label}</div>
            <div className="mt-2 text-[26px] leading-snug text-white/70">{x.rule}</div>
          </div>
        ))}
      </div>
      <p className="mt-12 text-[34px] text-white/70">
        Like es Sí o Imperdible. El ranking ordena por puntaje: Imperdible +3, Sí +2, Me da igual 0, No −1.
      </p>
    </div>,

    <div key="despues" className="flex h-full flex-col justify-center px-[140px]">
      <Title kicker="Y al final">La mesa y el mapa</Title>
      <div className="mt-14 grid grid-cols-2 gap-10">
        <div className="rounded-[40px] border border-line bg-surface p-12">
          <div className="text-[44px] font-extrabold">🗳️ La mesa</div>
          <p className="mt-4 text-[32px] leading-snug text-white/75">Marcamos juntos cada cosa:</p>
          <div className="mt-6 space-y-3 text-[38px] font-bold">
            <div>✅ Va</div>
            <div>🤔 Si da el tiempo</div>
            <div>❌ Ya fue</div>
          </div>
          <p className="mt-6 text-[28px] text-white/60">Un match puede quedar afuera si lo charlamos.</p>
        </div>
        <div className="rounded-[40px] border border-line bg-surface p-12">
          <div className="text-[44px] font-extrabold">🗺️ El mapa</div>
          <p className="mt-4 text-[32px] leading-snug text-white/75">
            El alojamiento, las zonas con sus estaciones de metro y todo lo que elegimos. Se filtra por lo que nos gustó, lo que quedó o por persona.
          </p>
        </div>
      </div>
    </div>,

    <div key="votar" className="flex h-full items-center justify-between px-[140px]">
      <div>
        <h1 className="font-display text-[190px] font-extrabold leading-[0.9]">¡A votar!</h1>
        <p className="mt-8 text-[46px] text-white/75">Cuando estén todos, revelamos Londres.</p>
      </div>
      <div onClick={stop}>
        <Qr size={420} />
      </div>
    </div>,
  ];

  return <SlideDeck slides={slides} onEnd={onEnd} label="Tutorial · flechas o clic para avanzar" />;
}
