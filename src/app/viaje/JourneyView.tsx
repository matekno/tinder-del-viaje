"use client";

import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { useMember } from "@/lib/client";
import { VEHICLE, companions, memberJourney, type Block, type DayEvent, type Journey, type Leg, type Night, type Stay } from "@/lib/journey";
import { cx, joinEs } from "@/lib/ui";

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function shortDate(date: string) {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

function dayLabel(date: string) {
  return `${WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${shortDate(date)}`;
}

const LEG_ICON = { avion: "✈️", bus: "🚌", tren: "🚆" };
const LEG_NAME = { avion: "Vuelo", bus: "Bus", tren: "Tren" };

export function JourneyView({ members, journey }: { members: string[]; journey: Journey }) {
  const member = useMember();
  const [picked, setPicked] = useState<string | null>(null);
  if (member === undefined) return null;
  const who = picked ?? (member && members.includes(member) ? member : members[0]);
  const { blocks, places, missing } = memberJourney(journey, who);
  const first = blocks[0];
  const last = blocks[blocks.length - 1];
  const start = first ? (first.kind === "dia" ? first.date : first.from) : null;
  const end = last ? (last.kind === "dia" ? last.date : last.to) : null;

  // Con quién comparte una estadía o un traslado.
  const withLabel = (group: string[], outsider?: string) => {
    const others = companions(group, who);
    if (others.length === members.length - 1) return `los ${members.length} juntos`;
    if (!others.length) return outsider ? `con ${outsider}` : "por su cuenta";
    return `con ${joinEs(others)}`;
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-16">
      <PhoneHeader title="El viaje" back="/" member={member} members={members} />

      <div className="no-scrollbar sticky top-0 z-20 flex gap-2 overflow-x-auto bg-bg px-4 py-2">
        {members.map((m) => (
          <button
            key={m}
            onClick={() => setPicked(m)}
            className={cx("flex shrink-0 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 text-sm font-semibold", who === m ? "bg-white text-black" : "bg-white/10")}
          >
            <Avatar name={m} members={members} size="sm" /> {m}
          </button>
        ))}
      </div>

      <section className="px-4 pt-2">
        <h1 className="font-display text-3xl font-extrabold">{who === member ? "Tu viaje" : `El viaje de ${who}`}</h1>
        {start && end && (
          <p className="mt-1 text-sm text-muted">
            Del {shortDate(start)} al {shortDate(end)} · {places.join(" → ")}
          </p>
        )}
        {missing > 0 && (
          <p className="mt-3 rounded-2xl bg-must/15 px-3 py-2 text-sm text-must">
            ⚠️ {missing === 1 ? "Falta cargar 1 dato" : `Faltan cargar ${missing} datos`}: están marcados en el día que corresponde.
          </p>
        )}
      </section>

      <div className="mt-4 space-y-3 px-4">
        {blocks.map((b) =>
          b.kind === "quietos" ? (
            <section key={b.from} className="rounded-3xl border border-line bg-surface/60 p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-muted">
                {b.from === b.to ? dayLabel(b.from) : `${shortDate(b.from)} al ${shortDate(b.to)}`}
              </div>
              <NightRow night={b.night} withLabel={withLabel} quiet />
            </section>
          ) : (
            <DayCard key={b.date} block={b} withLabel={withLabel} />
          ),
        )}
      </div>

      {journey.pending.length > 0 && (
        <section className="mx-4 mt-6 rounded-3xl border border-line p-4">
          <h2 className="font-display text-lg font-bold">Lo que falta confirmar</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {journey.pending.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="mt-4 px-6 text-center text-xs text-muted">Horas locales de cada lugar. Actualizado el {shortDate(journey.updated)}.</p>
    </main>
  );
}

type WithLabel = (group: string[], outsider?: string) => string;

function DayCard({ block, withLabel }: { block: Extract<Block, { kind: "dia" }>; withLabel: WithLabel }) {
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-surface">
      <h2 className="border-b border-line px-4 py-3 font-display text-xl font-extrabold">{dayLabel(block.date)}</h2>
      <ol className="space-y-3 p-4">
        {block.events.map((e, i) => (
          <EventRow key={i} e={e} withLabel={withLabel} />
        ))}
      </ol>
      {block.night && (
        <div className="border-t border-line px-4 pb-4 pt-3">
          <NightRow night={block.night} withLabel={withLabel} />
        </div>
      )}
    </section>
  );
}

function Row({ time, icon, title, children, tone }: { time?: string | null; icon: string; title: string; children?: React.ReactNode; tone?: "muted" }) {
  return (
    <li className="flex gap-3">
      <span className="w-11 shrink-0 pt-0.5 text-right text-sm tabular-nums text-muted">{time ?? ""}</span>
      <div className="min-w-0 flex-1">
        <div className={cx("font-semibold", tone === "muted" && "text-white/70")}>
          {icon} {title}
        </div>
        {children && <div className="mt-0.5 text-sm text-muted">{children}</div>}
      </div>
    </li>
  );
}

const Unverified = () => <span className="ml-1 rounded-full bg-white/10 px-2 py-0.5 text-xs">sin comprobante</span>;

function EventRow({ e, withLabel }: { e: DayEvent; withLabel: WithLabel }) {
  if (e.kind === "falta")
    return (
      <li className="rounded-2xl bg-must/15 px-3 py-2 text-sm text-must">⚠️ {e.text}</li>
    );
  if (e.kind === "espera")
    return (
      <li className="flex gap-3 text-sm text-muted">
        <span className="w-11 shrink-0" />
        <span>⏳ {e.text}</span>
      </li>
    );
  if ("leg" in e) {
    const l: Leg = e.leg;
    if (e.kind === "llega")
      return (
        <Row time={e.time ?? "?"} icon="📍" title={`Llegada a ${l.to}`} tone="muted">
          {l.arrive.place}
        </Row>
      );
    return (
      <Row time={e.time ?? "?"} icon={l.mode ? LEG_ICON[l.mode] : "🧭"} title={`${l.mode ? LEG_NAME[l.mode] : "Viaje"} a ${l.to}`}>
        {[l.depart.place ?? `Sale de ${l.from}`, l.carrier, withLabel(l.who)].filter(Boolean).join(" · ")}
        {!e.time && " · hora a confirmar"}
        {l.source === "cronograma" && <Unverified />}
        {l.note && <div>{l.note}</div>}
      </Row>
    );
  }
  const s: Stay = e.stay;
  if (e.kind === "entrada")
    return (
      <Row time={e.time} icon="🔑" title="Check-in">
        Desde las {e.time} · {s.lodging?.name ?? s.place}
        {s.lodging?.address && <div>{s.lodging.address}</div>}
      </Row>
    );
  return (
    <Row time={e.early ? null : e.time} icon="🧳" title={e.early ? "Check-out antes de salir" : "Check-out"}>
      {e.early ? `El límite es a las ${e.time}` : `Hasta las ${e.time}`} · {s.lodging?.name ?? s.place}
    </Row>
  );
}

function NightRow({ night, withLabel, quiet }: { night: Night; withLabel: WithLabel; quiet?: boolean }) {
  if (night.kind === "falta")
    return (
      <p className={cx("rounded-2xl bg-must/15 px-3 py-2 text-sm text-must", quiet && "mt-2")}>
        ⚠️ Falta cargar dónde duerme{night.place ? ` (queda en ${night.place})` : ""}.
      </p>
    );
  if (night.kind === "viaje")
    return (
      <p className="text-sm">
        🌙 <b>Noche en {night.leg.mode ? VEHICLE[night.leg.mode] : "viaje"}</b> <span className="text-muted">a {night.leg.to}</span>
      </p>
    );
  const s = night.stay;
  return (
    <div className={cx("text-sm", quiet && "mt-1")}>
      <div>
        {quiet ? "📍" : "🛏️"} <b>{quiet ? s.place : `Noche en ${s.place}`}</b> <span className="text-muted">· {withLabel(s.who, s.with)}</span>
        {s.source === "cronograma" && <Unverified />}
      </div>
      {s.lodging && (
        <div className="mt-0.5 text-muted">
          {s.lodging.name}
          {s.lodging.address ? ` · ${s.lodging.address}` : ""}
        </div>
      )}
    </div>
  );
}
