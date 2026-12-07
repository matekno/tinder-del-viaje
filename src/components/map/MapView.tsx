"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, AvatarStack } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { Photo } from "@/components/Photo";
import { VoteBar } from "@/components/VoteBar";
import { useMember, usePolling } from "@/lib/client";
import { buildZones, distance } from "@/lib/geo";
import { effective } from "@/lib/results";
import type { Card, CardResult, CityId, Decision, Line, MyVote, Results, Station, Trip } from "@/lib/types";
import { CATEGORY, CITY_FLAGS, CITY_NAMES, DURATION_LABEL, VOTES, badges, cx, memberColor, nextCity, cityVoters } from "@/lib/ui";
import type { MapStation, MapZone, Pin, View } from "./LeafletMap";

const LeafletMap = dynamic(() => import("./LeafletMap").then((m) => m.LeafletMap), {
  ssr: false,
  loading: () => <Loading />,
});

export type CityTransport = { lines: Record<string, Line>; stations: Station[]; access: Record<string, string> };

type Props = { trip: Trip; city: CityId; transport: CityTransport; tv?: boolean };
type Sel = { kind: "card"; id: string } | { kind: "zone"; id: string } | { kind: "base" } | { kind: "zones" } | null;
type Target = "centro" | "todo" | { zone: string } | { card: string };

const ZONE_COLORS = ["#38BDF8", "#F472B6", "#A3E635", "#FBBF24", "#C084FC", "#2DD4BF", "#FB7185", "#818CF8"];
const LIKE = ["si", "imperdible"];

function Loading() {
  return <div className="grid h-full place-items-center bg-[#111] text-muted">Cargando mapa…</div>;
}

export function MapView({ trip, city, transport, tv }: Props) {
  const member = useMember();
  const me = tv ? null : member;
  const cityInfo = trip.cities.find((c) => c.id === city)!;
  const base = cityInfo.base;
  const other: CityId = nextCity(trip, city);
  const href = (c: CityId) => (tv ? `/tv/mapa/${c}` : `/mapa/${c}`);

  const { data: cardsData, error } = usePolling<{ revealed: boolean; cards: Card[] }>(`/api/cards?city=${city}`, 0);
  const revealed = !!cardsData?.revealed;
  const { data: mine } = usePolling<{ votes: Record<string, MyVote> }>(me ? `/api/my-votes?member=${encodeURIComponent(me)}&city=${city}` : null, 0);
  const { data: results } = usePolling<Results>(revealed ? `/api/results?city=${city}` : null, 0);
  const { data: dec } = usePolling<{ decisions: Record<string, Decision> }>(revealed ? `/api/decisions?city=${city}` : null, 10000);

  const cards = useMemo(() => cardsData?.cards ?? [], [cardsData]);
  const myVotes = mine?.votes ?? {};
  const decisions = dec?.decisions ?? {};
  const byId = useMemo(() => new Map((results?.cards ?? []).map((r) => [r.card.id, r])), [results]);
  const anyDecision = Object.values(decisions).some((d) => d.status === "va" || d.status === "quizas");

  const [chosen, setChosen] = useState<string | null>(null);
  const filter = chosen ?? (revealed && results ? (anyDecision ? "va" : "matches") : "todas");
  const person = filter.startsWith("p:") ? filter.slice(2) : null;

  const [sel, setSel] = useState<Sel>(null);
  const [target, setTarget] = useState<{ key: number; t: Target }>({ key: 0, t: "centro" });
  const go = (t: Target) => setTarget((v) => ({ key: v.key + 1, t }));

  const filters: { id: string; label: string }[] = [{ id: "todas", label: "Todas" }];
  if (me) filters.push({ id: "mios", label: "♥ Mis likes" });
  if (revealed) {
    filters.push({ id: "va", label: "✅ Lo que va" }, { id: "matches", label: "Matches" }, { id: "imperdibles", label: "⭐ Imperdibles" });
  }

  function passes(c: Card) {
    const r = byId.get(c.id);
    const d = decisions[c.id];
    if (filter === "mios") return LIKE.includes(myVotes[c.id]?.value ?? "");
    if (filter === "va") return d?.status === "va" || d?.status === "quizas";
    if (filter === "matches") return r?.category === "total" || r?.category === "match";
    if (filter === "imperdibles") return !!r?.musts.length;
    if (person) return !!r?.likers.includes(person);
    return true;
  }

  const visible = cards.filter(passes);
  const home: [number, number] = [base.lat, base.lng];
  const isNear = (c: Card) => distance(home, [c.lat, c.lng]) <= 8000;
  const farVisible = visible.filter((c) => !isNear(c));

  const choose = (id: string) => setChosen(id);
  // Cada vez que cambia el filtro (a mano o porque llegaron los resultados) se reencuadra.
  const [fitted, setFitted] = useState(filter);
  if (fitted !== filter) {
    setFitted(filter);
    setTarget((v) => ({ key: v.key + 1, t: "centro" }));
  }

  const zones: MapZone[] = useMemo(
    () => buildZones(trip, city, cards, transport.stations).map((z, i) => ({ ...z, color: ZONE_COLORS[i % ZONE_COLORS.length], dim: false })),
    [trip, city, cards, transport.stations],
  );
  const shownZones = zones.map((z) => ({ ...z, dim: !visible.some((c) => c.zone === z.id) }));

  const stations: MapStation[] = transport.stations.map((s) => ({ ...s, color: transport.lines[s.lines[0]]?.color ?? "#999" }));

  const pins: Pin[] = visible.map((c) => {
    const r = byId.get(c.id);
    const d = decisions[c.id];
    const mv = myVotes[c.id];
    let ring = "#5b5368";
    let badge: string | null = null;
    if (person) {
      ring = memberColor(person, trip.members);
      if (r?.musts.includes(person)) badge = "⭐";
    } else {
      if (r) ring = CATEGORY[r.category].color;
      else if (mv) ring = VOTES[mv.value].color;
      if (d?.status === "va") badge = "✅";
      else if (d?.status === "quizas") badge = "🤔";
      else if (mv?.value === "imperdible") badge = "⭐";
      else if (mv?.value === "si") badge = "♥";
    }
    return { id: c.id, lat: c.lat, lng: c.lng, emoji: c.emoji, ring, badge, faded: d?.status === "nofue", title: c.name };
  });

  const selectedCard = sel?.kind === "card" ? cards.find((c) => c.id === sel.id) ?? null : null;
  const route: [number, number][] | null = selectedCard && selectedCard.stops.length > 1 ? selectedCard.stops.map((s) => [s.lat, s.lng]) : null;

  // "Centro": lo filtrado que queda cerca del alojamiento. "Excursiones": todo lo filtrado, aunque quede lejos.
  const view: View = (() => {
    const t = target.t;
    const pts = (list: Card[]) => list.flatMap((c) => [[c.lat, c.lng] as [number, number], ...c.stops.map((s) => [s.lat, s.lng] as [number, number])]);
    const at = (list: Card[]) => list.map((c) => [c.lat, c.lng] as [number, number]);
    let bounds: [number, number][] = [home];
    let maxZoom = 14.5;
    if (t === "centro") {
      const near = visible.filter(isNear);
      bounds = [home, ...at(near.length ? near : cards.filter(isNear))];
    } else if (t === "todo") bounds = [home, ...at(visible.length ? visible : cards)];
    else if ("zone" in t) {
      bounds = zones.find((z) => z.id === t.zone)?.shape ?? [home];
      maxZoom = 15;
    } else if ("card" in t) {
      const c = cards.find((x) => x.id === t.card);
      if (c) bounds = pts([c]);
      maxZoom = 16;
    }
    return { key: target.key, bounds, maxZoom };
  })();

  const pickCard = (id: string, fly = false) => {
    setSel({ kind: "card", id });
    // En el celu no hace falta volar: KeepVisible lo acomoda arriba de la ficha.
    if (fly && tv) go({ card: id });
  };
  const pickZone = (id: string, fly = false) => {
    setSel({ kind: "zone", id });
    if (fly) go({ zone: id });
  };

  const ctx: PanelCtx = { trip, city, transport, zones, byId, decisions, myVotes, visible, revealed, tv, pickCard, pickZone };

  const panel =
    sel?.kind === "card" && selectedCard ? (
      <CardPanel card={selectedCard} ctx={ctx} />
    ) : sel?.kind === "zone" ? (
      <ZonePanel zone={zones.find((z) => z.id === sel.id)!} ctx={ctx} />
    ) : sel?.kind === "base" ? (
      <BasePanel ctx={ctx} />
    ) : sel?.kind === "zones" || tv ? (
      <ZoneList ctx={ctx} />
    ) : null;

  const filterBar = (
    <div className={cx("flex gap-2", tv ? "flex-wrap" : "no-scrollbar overflow-x-auto px-3 pb-2")}>
      {filters.map((f) => (
        <button
          key={f.id}
          onClick={() => choose(f.id)}
          className={cx(
            "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition",
            filter === f.id ? "border-white bg-white text-black" : "border-line bg-white/5 text-white",
            tv && "px-4 py-2 text-base",
          )}
        >
          {f.label}
        </button>
      ))}
      {revealed &&
        trip.members.map((m) => (
          <button
            key={m}
            onClick={() => choose(filter === `p:${m}` ? "todas" : `p:${m}`)}
            className={cx("shrink-0 rounded-full p-0.5 transition", filter === `p:${m}` ? "ring-2 ring-white" : "opacity-70")}
            title={`Lo que le gustó a ${m}`}
          >
            <Avatar name={m} members={trip.members} size="sm" />
          </button>
        ))}
    </div>
  );

  const summary = (
    <span>
      {visible.length} {visible.length === 1 ? "lugar" : "lugares"}
      {person ? ` que le gustaron a ${person}` : ""}
      {farVisible.length > 0 && (
        <>
          {" · "}
          <button onClick={() => go("todo")} className="font-semibold text-accent underline-offset-2 hover:underline">
            {farVisible.length} lejos ›
          </button>
        </>
      )}
    </span>
  );

  const mapEl =
    error ? (
      <div className="grid h-full place-items-center p-6 text-center text-muted">No pude cargar las cartas. ¿Hay conexión?</div>
    ) : !cardsData ? (
      <Loading />
    ) : (
      <LeafletMap
        base={base}
        pins={pins}
        zones={shownZones}
        stations={stations}
        route={route}
        selected={sel?.kind === "card" ? sel.id : null}
        view={view}
        tv={tv}
        onPin={(id) => pickCard(id)}
        onZone={(id) => pickZone(id)}
        onBase={() => setSel({ kind: "base" })}
        onBackground={() => setSel(null)}
      />
    );

  const viewButtons = (
    <div className={cx("flex gap-2", tv ? "" : "flex-col")}>
      <button onClick={() => go("centro")} className="rounded-full border border-line bg-surface/90 px-3 py-2 text-sm font-semibold shadow-lg backdrop-blur">
        🏠 Centro
      </button>
      <button onClick={() => go("todo")} className="rounded-full border border-line bg-surface/90 px-3 py-2 text-sm font-semibold shadow-lg backdrop-blur">
        🚆 Excursiones
      </button>
      {!tv && (
        <button
          onClick={() => setSel(sel?.kind === "zones" ? null : { kind: "zones" })}
          className="rounded-full border border-line bg-surface/90 px-3 py-2 text-sm font-semibold shadow-lg backdrop-blur"
        >
          🗺️ Zonas
        </button>
      )}
    </div>
  );

  if (tv) {
    return (
      <main className="flex h-dvh w-full overflow-hidden bg-bg">
        <div className="relative flex-1">
          {mapEl}
          <div className="absolute bottom-6 left-1/2 z-[1000] -translate-x-1/2">{viewButtons}</div>
        </div>
        <aside className="flex w-[440px] shrink-0 flex-col border-l border-line bg-surface">
          <div className="space-y-4 border-b border-line p-5">
            <div className="flex items-center gap-3">
              <Link href="/tv?lobby" className="rounded-xl bg-white/10 px-3 py-1.5 font-semibold">
                ‹ Lobby
              </Link>
              <h1 className="flex-1 font-display text-2xl font-bold">
                {CITY_FLAGS[city]} Mapa de {CITY_NAMES[city]}
              </h1>
              <Link href={href(other)} className="rounded-xl bg-white/10 px-3 py-1.5 font-semibold">
                {CITY_FLAGS[other]}
              </Link>
            </div>
            {filterBar}
            <div className="text-sm text-muted">{summary}</div>
            {revealed && !person && <Legend />}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {sel && sel.kind !== "zones" && (
              <button onClick={() => setSel(null)} className="mx-5 mt-4 text-sm font-semibold text-muted">
                ‹ Todas las zonas
              </button>
            )}
            {panel}
          </div>
        </aside>
      </main>
    );
  }

  return (
    <main className="flex h-dvh flex-col bg-bg">
      <PhoneHeader
        title={`Mapa de ${CITY_NAMES[city]}`}
        back="/"
        member={member}
        members={trip.members}
        right={
          <Link href={href(other)} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold">
            {CITY_FLAGS[other]} {CITY_NAMES[other]}
          </Link>
        }
      />
      {filterBar}
      <div className="relative min-h-0 flex-1">
        {mapEl}
        <div className="absolute left-3 top-3 z-[1000] rounded-full bg-black/70 px-3 py-1 text-xs font-semibold">{summary}</div>
        <div className="absolute right-3 top-3 z-[1000]">{viewButtons}</div>
        {panel && (
          <div className="absolute inset-x-0 bottom-0 z-[1001] max-h-[58%] overflow-y-auto rounded-t-3xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="sticky top-0 z-10 flex justify-end bg-surface/95 px-3 pt-2 backdrop-blur">
              <button onClick={() => setSel(null)} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10" aria-label="Cerrar">
                ✕
              </button>
            </div>
            {panel}
          </div>
        )}
      </div>
    </main>
  );
}

type PanelCtx = {
  trip: Trip;
  city: CityId;
  transport: CityTransport;
  zones: MapZone[];
  byId: Map<string, CardResult>;
  decisions: Record<string, Decision>;
  myVotes: Record<string, MyVote>;
  visible: Card[];
  revealed: boolean;
  tv?: boolean;
  pickCard: (id: string, fly?: boolean) => void;
  pickZone: (id: string, fly?: boolean) => void;
};

const DECISION_LABEL: Record<Decision["status"], string> = { va: "✅ Va", quizas: "🤔 Si da el tiempo", nofue: "❌ Ya fue" };

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {(["total", "match", "subgrupo", "capricho", "descartada"] as const).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border-2" style={{ borderColor: CATEGORY[k].color }} />
          {CATEGORY[k].label}
        </span>
      ))}
      <span>✅ va · 🤔 si da el tiempo</span>
    </div>
  );
}

function Lines({ ids, lines }: { ids: string[]; lines: Record<string, Line> }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {ids.map((id) => {
        const l = lines[id];
        if (!l) return null;
        return (
          <span key={id} className="rounded px-1.5 py-0.5 text-[11px] font-bold leading-none" style={{ background: l.color, color: l.dark ? "#000" : "#fff" }}>
            {l.name}
          </span>
        );
      })}
    </span>
  );
}

function StationList({ stations, lines }: { stations: Station[]; lines: Record<string, Line> }) {
  if (!stations.length) return null;
  return (
    <ul className="space-y-1.5">
      {stations.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">🚇 {s.name}</span>
          <Lines ids={s.lines} lines={lines} />
        </li>
      ))}
    </ul>
  );
}

function CardRow({ card, ctx }: { card: Card; ctx: PanelCtx }) {
  const r = ctx.byId.get(card.id);
  const d = ctx.decisions[card.id];
  return (
    <button onClick={() => ctx.pickCard(card.id, true)} className="flex w-full items-center gap-3 rounded-2xl bg-white/5 p-2 text-left">
      <Photo card={card} collage={false} emojiSize="text-2xl" className="h-12 w-12 shrink-0 overflow-hidden rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{card.name}</span>
        <span className="block truncate text-xs text-muted">
          {r ? `${CATEGORY[r.category].label} · ${r.likes} likes` : card.tagline}
        </span>
      </span>
      {d && <span className="text-lg">{DECISION_LABEL[d.status].split(" ")[0]}</span>}
    </button>
  );
}

function CardPanel({ card, ctx }: { card: Card; ctx: PanelCtx }) {
  const r = ctx.byId.get(card.id);
  const d = ctx.decisions[card.id];
  const mv = ctx.myVotes[card.id];
  const variantId = d?.variant ?? r?.topVariant ?? mv?.variant ?? null;
  const eff = effective(card, variantId);
  const zone = ctx.zones.find((z) => z.id === card.zone);
  const zoneStations = ctx.transport.stations.filter((s) => s.zones.includes(card.zone));
  const access = ctx.transport.access[card.zone];
  return (
    <div className="space-y-4 p-4 pt-1">
      <Photo card={card} emojiSize="text-6xl" className={cx("w-full overflow-hidden rounded-2xl", ctx.tv ? "h-52" : "h-32")} />
      <div>
        <h2 className="font-display text-2xl font-bold leading-tight">
          {card.emoji} {card.name}
        </h2>
        <p className="text-sm text-muted">{card.tagline}</p>
        {card.custom && <p className="mt-1 text-xs text-white/50">✨ La sumó el grupo. El punto es aproximado: el centro de la zona.</p>}
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {eff.label && <span className="rounded-full bg-accent/20 px-2.5 py-1 font-semibold text-accent">{eff.label}</span>}
        <span className="rounded-full bg-white/10 px-2.5 py-1">{eff.price.label}</span>
        <span className="rounded-full bg-white/10 px-2.5 py-1">{DURATION_LABEL[eff.duration.class]}</span>
        {badges(card).map((b) => (
          <span key={b} className="rounded-full bg-white/10 px-2.5 py-1">
            {b}
          </span>
        ))}
      </div>

      {mv && !r && (
        <p className="text-sm">
          Tu voto: <b style={{ color: VOTES[mv.value].color }}>{VOTES[mv.value].label}</b>
        </p>
      )}

      {r && (
        <div className="space-y-2 rounded-2xl bg-white/5 p-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold" style={{ color: CATEGORY[r.category].color }}>
              {CATEGORY[r.category].label}
            </span>
            {d && <span className="font-semibold">{DECISION_LABEL[d.status]}</span>}
          </div>
          <VoteBar r={r} members={cityVoters(ctx.trip, ctx.city).length} />
          {r.likers.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-muted">
              <AvatarStack names={r.likers} members={ctx.trip.members} />
              <span>
                {r.likes} {r.likes === 1 ? "like" : "likes"}
                {r.musts.length ? ` · ⭐ ${r.musts.join(", ")}` : ""}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Cómo llegar desde el alojamiento</h3>
        {(card.travel_note || access) && <p className="text-sm">{card.travel_note || access}</p>}
        <StationList stations={zoneStations} lines={ctx.transport.lines} />
        {zone && (
          <button onClick={() => ctx.pickZone(zone.id, true)} className="text-sm font-semibold text-accent">
            Ver la zona: {zone.short} ›
          </button>
        )}
      </div>

      {card.stops.length > 1 && (
        <div className="space-y-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Recorrido</h3>
          <p className="text-sm">{card.stops.map((s) => s.name).join(" → ")}</p>
        </div>
      )}

      {card.link && (
        <a href={card.link} target="_blank" rel="noreferrer" className="block text-sm font-semibold text-accent">
          Web oficial ↗
        </a>
      )}
    </div>
  );
}

function ZonePanel({ zone, ctx }: { zone: MapZone; ctx: PanelCtx }) {
  const stations = ctx.transport.stations.filter((s) => s.zones.includes(zone.id));
  const inZone = ctx.visible.filter((c) => c.zone === zone.id);
  return (
    <div className="space-y-4 p-4 pt-1">
      <div className="flex items-center gap-2">
        <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: zone.color }} />
        <h2 className="font-display text-xl font-bold leading-tight">{zone.name}</h2>
      </div>
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Cómo llegar desde el alojamiento</h3>
        {ctx.transport.access[zone.id] && <p className="text-sm">{ctx.transport.access[zone.id]}</p>}
        <StationList stations={stations} lines={ctx.transport.lines} />
      </div>
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
          {inZone.length ? `${inZone.length} ${inZone.length === 1 ? "lugar" : "lugares"} con este filtro` : "Nada con este filtro"}
        </h3>
        {inZone.map((c) => (
          <CardRow key={c.id} card={c} ctx={ctx} />
        ))}
      </div>
    </div>
  );
}

function BasePanel({ ctx }: { ctx: PanelCtx }) {
  const info = ctx.trip.cities.find((c) => c.id === ctx.city)!;
  const stations = ctx.transport.stations.filter((s) => s.zones.includes("base"));
  return (
    <div className="space-y-4 p-4 pt-1">
      <div>
        <h2 className="font-display text-2xl font-bold">🏠 Alojamiento</h2>
        <p className="text-sm text-muted">{info.base.address}</p>
      </div>
      {info.base.note && <p className="rounded-2xl bg-white/5 p-3 text-sm">{info.base.note}</p>}
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Estaciones cerca</h3>
        {ctx.transport.access.base && <p className="text-sm">{ctx.transport.access.base}</p>}
        <StationList stations={stations} lines={ctx.transport.lines} />
      </div>
    </div>
  );
}

function ZoneList({ ctx }: { ctx: PanelCtx }) {
  const rows = ctx.zones
    .map((z) => ({ z, n: ctx.visible.filter((c) => c.zone === z.id).length }))
    .sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || Number(a.z.far) - Number(b.z.far) || b.n - a.n);
  return (
    <div className="space-y-2 p-4 pt-1">
      <h2 className="font-display text-lg font-bold">Zonas</h2>
      {rows.map(({ z, n }) => (
        <button
          key={z.id}
          onClick={() => ctx.pickZone(z.id, true)}
          className={cx("flex w-full items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5 text-left", !n && "opacity-50")}
        >
          <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: z.color }} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{z.name}</span>
            {ctx.transport.access[z.id] && <span className="line-clamp-1 text-xs text-muted">{ctx.transport.access[z.id]}</span>}
          </span>
          <span className="text-sm font-bold tabular-nums">{n}</span>
        </button>
      ))}
    </div>
  );
}
