"use client";

import confetti from "canvas-confetti";
import { motion } from "framer-motion";
import Link from "next/link";
import { useEffect } from "react";
import { Avatar, AvatarStack } from "@/components/Avatar";
import { Photo } from "@/components/Photo";
import { SlideDeck, stop } from "@/components/tv/SlideDeck";
import { Stage } from "@/components/tv/Stage";
import { VoteBar } from "@/components/VoteBar";
import { usePolling } from "@/lib/client";
import { effective } from "@/lib/results";
import type { CardResult, CityId, Results, Trip } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, joinEs, memberColor, minutesLabel, money, cityVoters } from "@/lib/ui";

const GRAVE_LINES = ["Acá descansan las que nadie quiso.", "Ni con descuento.", "Que en paz descansen. Nadie las va a extrañar."];

function chunk<T>(items: T[], n: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

function Kicker({ children }: { children: React.ReactNode }) {
  return <div className="text-[30px] font-bold uppercase tracking-[0.3em] text-accent">{children}</div>;
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center px-[120px] text-center">{children}</div>;
}

function Cover({ r, trip }: { r: Results; trip: Trip }) {
  const photos = r.matches.slice(0, 8);
  return (
    <div className="relative h-full">
      <div className="absolute inset-0 grid grid-cols-4 grid-rows-2 opacity-35 blur-[2px]">
        {photos.map((m) => (
          <Photo key={m.card.id} card={m.card} collage={false} className="h-full w-full" />
        ))}
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-bg/60 via-bg/80 to-bg" />
      <div className="relative">
        <Center>
          <Kicker>{trip.name} · Resultados</Kicker>
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", damping: 12 }}
            className="mt-6 text-[180px] leading-none"
          >
            {CITY_FLAGS[r.city]}
          </motion.div>
          <h1 className="font-display text-[230px] font-extrabold leading-[0.9] tracking-tight">{r.cityName}</h1>
          <div className="mt-14 flex gap-20 text-[46px]">
            <Stat n={`${r.totalVotes}`} label="votos" />
            <Stat n={`${r.likePct}%`} label="fueron likes" />
            <Stat n={`${r.numbers.matches}`} label="matches" />
          </div>
        </Center>
      </div>
    </div>
  );
}

function Stat({ n, label }: { n: string; label: string }) {
  return (
    <div>
      <div className="font-display text-[110px] font-extrabold leading-none">{n}</div>
      <div className="mt-2 text-white/60">{label}</div>
    </div>
  );
}

function Cemetery({ r, line }: { r: Results; line: string }) {
  const list = r.cementerio.slice(0, 12);
  return (
    <div className="flex h-full flex-col px-[110px] py-[80px]">
      <Kicker>Arrancamos por abajo</Kicker>
      <h1 className="mt-2 font-display text-[110px] font-extrabold leading-none">El cementerio 🪦</h1>
      <p className="mt-4 text-[38px] text-white/60">{list.length ? line : "Nadie fue al cementerio. Qué grupo más buena onda."}</p>
      <div className="mt-12 grid grid-cols-6 gap-6">
        {list.map((x, i) => (
          <motion.div
            key={x.card.id}
            initial={{ y: 60, opacity: 0, rotate: 0 }}
            animate={{ y: 0, opacity: 1, rotate: i % 2 ? 2 : -2 }}
            transition={{ delay: 0.08 * i }}
            className="overflow-hidden rounded-t-[120px] border-4 border-[#3a3545] bg-[#1d1a24]"
          >
            <Photo card={x.card} collage={false} gray className="h-[170px] w-full" emojiSize="text-6xl" />
            <div className="p-4 text-center">
              <div className="text-[18px] font-bold tracking-[0.3em] text-white/40">QEPD</div>
              <div className="mt-1 text-[24px] font-bold leading-tight">{x.card.name}</div>
            </div>
          </motion.div>
        ))}
      </div>
      {r.cementerio.length > list.length && <p className="mt-8 text-[32px] text-white/50">y {r.cementerio.length - list.length} más…</p>}
    </div>
  );
}

function Capricho({ x, trip }: { x: CardResult; trip: Trip }) {
  const who = x.musts[0];
  return (
    <div className="flex h-full">
      <Photo card={x.card} className="h-full w-[52%]" emojiSize="text-[220px]" />
      <div className="flex flex-1 flex-col justify-center px-[90px]">
        <Kicker>Capricho</Kicker>
        <div className="mt-6 text-[52px] text-white/70">El capricho de</div>
        <div className="font-display text-[150px] font-extrabold leading-none" style={{ color: memberColor(who, trip.members) }}>
          {joinEs(x.musts)}
        </div>
        <div className="mt-10 font-display text-[72px] font-extrabold leading-tight">
          {x.card.emoji} {x.card.name}
        </div>
        <p className="mt-6 text-[36px] text-white/60">La puso imperdible y nadie más la quiso 🙃</p>
      </div>
    </div>
  );
}

function Subgroups({ items, trip, page, pages }: { items: CardResult[]; trip: Trip; page: number; pages: number }) {
  return (
    <div className="flex h-full flex-col px-[110px] py-[80px]">
      <Kicker>Planes para subgrupo {pages > 1 ? `· ${page}/${pages}` : ""}</Kicker>
      <h1 className="mt-2 font-display text-[100px] font-extrabold leading-none">No todos, pero algunos sí 👯</h1>
      <div className="mt-14 grid flex-1 grid-cols-3 gap-10">
        {items.map((x, i) => (
          <motion.div
            key={x.card.id}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.12 * i }}
            className="flex flex-col overflow-hidden rounded-[36px] border border-line bg-surface"
          >
            <Photo card={x.card} className="h-[330px] w-full" emojiSize="text-8xl" />
            <div className="flex flex-1 flex-col p-8">
              <div className="font-display text-[44px] font-extrabold leading-tight">{x.card.name}</div>
              <div className="mt-auto flex items-center gap-4 pt-6">
                <AvatarStack names={x.likers} members={trip.members} size="lg" />
              </div>
              <div className="mt-3 text-[28px] text-white/70">La quieren {joinEs(x.likers)}</div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function Confetti() {
  useEffect(() => {
    const fire = (x: number) =>
      confetti({
        particleCount: 160,
        spread: 90,
        startVelocity: 55,
        origin: { x, y: 0.7 },
      });
    fire(0.2);
    fire(0.8);
    const id = setTimeout(
      () =>
        confetti({
          particleCount: 250,
          spread: 160,
          origin: { x: 0.5, y: 0.4 },
        }),
      500,
    );
    return () => clearTimeout(id);
  }, []);
  return null;
}

function Rank({ x, pos, trip }: { x: CardResult; pos: number; trip: Trip }) {
  const e = effective(x.card, x.topVariant);
  const variants = x.variants.filter((v) => v.count);
  return (
    <div className="flex h-full">
      {pos === 1 && <Confetti />}
      <div className="relative h-full w-[50%]">
        <Photo card={x.card} className="h-full w-full" emojiSize="text-[220px]" />
        {x.category === "total" && (
          <motion.div
            initial={{ scale: 3, opacity: 0, rotate: -30 }}
            animate={{ scale: 1, opacity: 1, rotate: -12 }}
            transition={{ delay: 0.5, type: "spring", damping: 10 }}
            className="absolute bottom-16 left-12 rounded-3xl border-[10px] border-must bg-black/50 px-10 py-4 font-display text-[80px] font-black text-must"
          >
            MATCH TOTAL
          </motion.div>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-center px-[80px]">
        <motion.div
          initial={{ x: 60, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          className="font-display text-[150px] font-extrabold leading-none text-accent"
        >
          {pos === 1 ? "🥇 #1" : `#${pos}`}
        </motion.div>
        <h1 className="mt-4 font-display text-[84px] font-extrabold leading-[0.95]">{x.card.name}</h1>
        <p className="mt-4 text-[34px] text-white/65">{x.card.tagline}</p>
        <div className="mt-10">
          <VoteBar r={x} members={cityVoters(trip, x.card.city).length} big />
        </div>
        {x.musts.length > 0 && (
          <div className="mt-8 flex items-center gap-4 text-[36px] font-bold text-must">
            ⭐ Imperdible para {joinEs(x.musts)}
            <AvatarStack names={x.musts} members={trip.members} size="md" />
          </div>
        )}
        <div className="mt-8 flex flex-wrap gap-4 text-[30px]">
          <span className="rounded-full bg-white/10 px-6 py-2">💷 {e.price.label}</span>
          <span className="rounded-full bg-white/10 px-6 py-2">⏱ {minutesLabel(e.duration.minutes)}</span>
          <span className="rounded-full bg-white/10 px-6 py-2">{x.score} puntos</span>
        </div>
        {variants.length > 0 && (
          <div className="mt-8 space-y-2 text-[30px]">
            {x.variants.map((v) => (
              <div key={v.id} className="flex items-center gap-4">
                <div
                  className="h-5 rounded-full bg-accent"
                  style={{
                    width: `${Math.max(v.count, 0.15) * 60}px`,
                    opacity: v.count ? 1 : 0.3,
                  }}
                />
                <span className={v.count ? "" : "text-white/40"}>
                  {v.label}: <b>{v.count}</b>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Numbers({ r }: { r: Results }) {
  const hours = Math.round(r.numbers.matchMinutes / 6) / 10;
  const pct = Math.min(100, (hours / r.numbers.availableHours) * 100);
  return (
    <div className="flex h-full flex-col justify-center px-[140px]">
      <Kicker>Los números</Kicker>
      <h1 className="mt-2 font-display text-[100px] font-extrabold leading-none">Si hacemos todos los matches…</h1>
      <div className="mt-16 grid grid-cols-2 gap-14">
        <div className="rounded-[40px] border border-line bg-surface p-12">
          <div className="text-[36px] text-white/60">Cuesta por persona</div>
          <div className="mt-3 font-display text-[150px] font-extrabold leading-none">{money(r.numbers.cost, r.currency)}</div>
          <div className="mt-4 text-[30px] text-white/50">{r.numbers.matches} actividades, con la opción más votada de cada una</div>
        </div>
        <div className="rounded-[40px] border border-line bg-surface p-12">
          <div className="text-[36px] text-white/60">Horas</div>
          <div className="mt-3 font-display text-[150px] font-extrabold leading-none">
            {hours} <span className="text-[70px] text-white/50">de {r.numbers.availableHours} h</span>
          </div>
          <div className="mt-6 h-8 overflow-hidden rounded-full bg-white/10">
            <motion.div
              className="h-full rounded-full"
              style={{
                background: hours > r.numbers.availableHours ? "#f43f5e" : "#22c55e",
              }}
              initial={{ width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 1.2 }}
            />
          </div>
        </div>
      </div>
      <p className="mt-12 text-[40px] text-white/75">
        Tenemos {r.numbers.availableHours} h en {r.cityName} y los matches suman {hours} h.
        {hours > r.numbers.availableHours ? " No entra todo: hay que elegir." : " Entra y sobra."}
      </p>
    </div>
  );
}

function Pair({
  p,
  title,
  emoji,
  color,
  members,
}: {
  p: { a: string; b: string; sim: number };
  title: string;
  emoji: string;
  color: string;
  members: string[];
}) {
  return (
    <div className="flex flex-col items-center rounded-[40px] border border-line bg-surface p-14">
      <div className="text-[40px] font-bold" style={{ color }}>
        {title}
      </div>
      <div className="mt-10 flex items-center gap-8">
        <Avatar name={p.a} members={members} size="lg" className="!h-36 !w-36 !text-[64px]" />
        <motion.span initial={{ scale: 0 }} animate={{ scale: [0, 1.4, 1] }} transition={{ delay: 0.4 }} className="text-[100px]">
          {emoji}
        </motion.span>
        <Avatar name={p.b} members={members} size="lg" className="!h-36 !w-36 !text-[64px]" />
      </div>
      <div className="mt-8 font-display text-[64px] font-extrabold">
        {p.a} y {p.b}
      </div>
      <div className="mt-2 text-[36px] text-white/60">Coincidieron {Math.round(p.sim * 100)}%</div>
    </div>
  );
}

function Affinity({ r, trip }: { r: Results; trip: Trip }) {
  const { best, worst } = r.affinity;
  return (
    <div className="flex h-full flex-col justify-center px-[120px]">
      <Kicker>Afinidad</Kicker>
      <h1 className="mt-2 font-display text-[100px] font-extrabold leading-none">Almas gemelas y polos opuestos</h1>
      <div className="mt-14 grid grid-cols-2 gap-12">
        {best && <Pair p={best} title="Almas gemelas" emoji="💞" color="#ec4899" members={trip.members} />}
        {worst && <Pair p={worst} title="Polos opuestos" emoji="⚡" color="#38bdf8" members={trip.members} />}
      </div>
    </div>
  );
}

function Col({ title, items, tone }: { title: string; items: CardResult[]; tone: string }) {
  return (
    <div className="rounded-[40px] border border-line bg-surface p-10">
      <div className="text-[40px] font-extrabold" style={{ color: tone }}>
        {title}
      </div>
      <div className="mt-6 space-y-4">
        {items.length === 0 && <div className="text-[30px] text-white/40">Ninguna.</div>}
        {items.slice(0, 5).map((x) => (
          <div key={x.card.id} className="flex items-center gap-5">
            <Photo card={x.card} collage={false} className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl" emojiSize="text-4xl" />
            <span className="text-[34px] font-bold">{x.card.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AriSlide({ r }: { r: Results }) {
  return (
    <div className="flex h-full flex-col justify-center px-[120px]">
      <Kicker>Ari vs. el grupo</Kicker>
      <h1 className="mt-2 font-display text-[100px] font-extrabold leading-none">¿Le hicieron caso a Ari?</h1>
      <div className="mt-14 grid grid-cols-2 gap-12">
        <Col title="Ari dijo Non… y salió match" items={r.ari.nonMatches} tone="#22c55e" />
        <Col title="Ari dijo Sis… y fue al cementerio" items={r.ari.sisDescartadas} tone="#f43f5e" />
      </div>
    </div>
  );
}

function ClaudeSlide({ r }: { r: Results }) {
  const verdict: Record<string, string> = {
    si: "Sí",
    no: "No",
    depende: "Depende",
  };
  return (
    <div className="flex h-full flex-col justify-center px-[120px]">
      <Kicker>El top 3 según Claude</Kicker>
      <h1 className="mt-2 font-display text-[100px] font-extrabold leading-none">Claude decía…</h1>
      <div className="mt-14 grid grid-cols-3 gap-10">
        {r.ari.claude.map((c, i) => (
          <motion.div
            key={c.name}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.2 * i }}
            className="rounded-[36px] border border-line bg-surface p-10"
          >
            <div className="font-display text-[48px] font-extrabold leading-tight">{c.name}</div>
            <div className="mt-4 inline-block rounded-full bg-accent/20 px-5 py-1 text-[28px] font-bold text-accent">{verdict[c.verdict] ?? c.verdict}</div>
            <p className="mt-6 text-[32px] leading-snug text-white/75">“{c.note}”</p>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function Closing({ city }: { city: CityId }) {
  return (
    <Center>
      <div className="text-[150px]">📲</div>
      <h1 className="mt-6 font-display text-[120px] font-extrabold leading-none">Los resultados quedaron en la app</h1>
      <p className="mt-8 text-[40px] text-white/60">Ahora, a la mesa: decidimos qué va de verdad.</p>
      <div className="mt-16 flex gap-8" onClick={stop}>
        <Link href={`/tv/mesa/${city}`} className="rounded-3xl bg-accent px-12 py-7 text-[40px] font-bold">
          🗳️ Ir a la mesa
        </Link>
        <Link href={`/tv/mapa/${city}`} className="rounded-3xl bg-white/10 px-12 py-7 text-[40px] font-bold">
          🗺️ Ver el mapa
        </Link>
        <Link href="/tv?lobby" className="rounded-3xl bg-white/5 px-12 py-7 text-[40px] font-semibold text-white/70">
          Volver al lobby
        </Link>
      </div>
    </Center>
  );
}

function Section({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <Center>
      <Kicker>{kicker}</Kicker>
      <h1 className="mt-4 font-display text-[170px] font-extrabold leading-none">{title}</h1>
      {sub && <p className="mt-8 text-[44px] text-white/60">{sub}</p>}
    </Center>
  );
}

export function Show({ trip, city }: { trip: Trip; city: CityId }) {
  const { data: r, error } = usePolling<Results>(`/api/results?city=${city}`, 0);

  if (error?.status === 403) {
    return (
      <Stage>
        <Center>
          <div className="text-[150px]">🤫</div>
          <h1 className="font-display text-[110px] font-extrabold">{CITY_NAMES[city]} todavía no se reveló</h1>
          <Link href="/tv?lobby" className="mt-12 rounded-3xl bg-accent px-12 py-7 text-[40px] font-bold">
            Ir al lobby
          </Link>
        </Center>
      </Stage>
    );
  }
  if (!r) return <Stage>{null}</Stage>;

  const line = GRAVE_LINES[Math.max(0, trip.cities.findIndex((c) => c.id === city)) % GRAVE_LINES.length];
  const groups = chunk(r.subgrupos, 3);
  const ranking = [...r.ranking].reverse();
  const slides: React.ReactNode[] = [
    <Cover key="cover" r={r} trip={trip} />,
    <Cemetery key="cementerio" r={r} line={line} />,
    ...r.caprichos.map((x) => <Capricho key={`cap-${x.card.id}`} x={x} trip={trip} />),
    ...groups.map((g, i) => <Subgroups key={`sub-${i}`} items={g} trip={trip} page={i + 1} pages={groups.length} />),
    <Section
      key="rank-intro"
      kicker="Ahora sí"
      title="El ranking"
      sub={r.ranking.length ? `${r.numbers.matches} matches. Del puesto ${r.ranking.length} al 1.` : "No hubo matches. Uy."}
    />,
    ...ranking.map((x) => <Rank key={`rank-${x.card.id}`} x={x} pos={r.ranking.indexOf(x) + 1} trip={trip} />),
    <Numbers key="numeros" r={r} />,
  ];
  if (r.affinity.best) slides.push(<Affinity key="afinidad" r={r} trip={trip} />);
  if (r.ari.nonMatches.length || r.ari.sisDescartadas.length) slides.push(<AriSlide key="ari" r={r} />);
  if (r.ari.claude.length) slides.push(<ClaudeSlide key="claude" r={r} />);
  slides.push(<Closing key="cierre" city={city} />);

  return (
    <Stage>
      <SlideDeck slides={slides} label={`${CITY_FLAGS[city]} ${r.cityName}`} />
    </Stage>
  );
}
