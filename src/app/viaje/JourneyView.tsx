"use client";

import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { useMember } from "@/lib/client";
import { companions, memberJourney, type Block, type Journey } from "@/lib/journey";
import { cx, joinEs } from "@/lib/ui";
import { CalendarView } from "./CalendarView";
import { EventRow, NightRow, dayLabel, shortDate, type WithLabel } from "./rows";

type Mode = "calendario" | "lista";

export function JourneyView({ members, journey }: { members: string[]; journey: Journey }) {
  const member = useMember();
  const [mode, setMode] = useState<Mode>("calendario");
  // undefined: todavía no eligió a nadie. null: todos (solo en el calendario).
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  if (member === undefined) return null;
  const me = member && members.includes(member) ? member : null;
  const calendar = mode === "calendario";
  const who = calendar ? (picked ?? null) : (picked ?? me ?? members[0]);
  const chip = (on: boolean) => cx("flex h-9 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-3 text-sm font-semibold", on ? "bg-white text-black" : "bg-white/10");

  return (
    <main className={cx("mx-auto flex min-h-dvh flex-col pb-16", calendar ? "max-w-md md:max-w-3xl lg:max-w-7xl" : "max-w-md")}>
      <PhoneHeader
        title="El viaje"
        back="/"
        member={member}
        members={members}
        right={
          <div className="flex rounded-full bg-white/10 p-0.5 text-xs font-semibold" role="tablist" aria-label="Cómo ver el viaje">
            {(["calendario", "lista"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cx("rounded-full px-3 py-1.5", mode === m && "bg-white text-black")}>
                {m === "calendario" ? "Calendario" : "Día a día"}
              </button>
            ))}
          </div>
        }
      />

      <div className="no-scrollbar sticky top-0 z-20 flex h-12 items-center gap-2 overflow-x-auto bg-bg px-4">
        {calendar && (
          <button onClick={() => setPicked(null)} className={cx(chip(who === null), "pl-3")}>
            Todos
          </button>
        )}
        {members.map((m) => (
          <button key={m} onClick={() => setPicked(m)} className={chip(who === m)}>
            <Avatar name={m} members={members} size="sm" /> {m}
          </button>
        ))}
      </div>

      {calendar ? <CalendarView journey={journey} members={members} who={who} me={me} /> : <DayList journey={journey} members={members} who={who!} me={me} />}
      <p className="mt-4 px-6 text-center text-xs text-muted">Horas locales de cada lugar. Actualizado el {shortDate(journey.updated)}.</p>
    </main>
  );
}

function DayList({ journey, members, who, me }: { journey: Journey; members: string[]; who: string; me: string | null }) {
  const { blocks, places, missing } = memberJourney(journey, who);
  const first = blocks[0];
  const last = blocks[blocks.length - 1];
  const start = first ? (first.kind === "dia" ? first.date : first.from) : null;
  const end = last ? (last.kind === "dia" ? last.date : last.to) : null;

  // Con quién comparte una estadía o un traslado.
  const withLabel: WithLabel = (group, outsider) => {
    const others = companions(group, who);
    if (others.length === members.length - 1) return `los ${members.length} juntos`;
    if (!others.length) return outsider ? `con ${outsider}` : "por su cuenta";
    return `con ${joinEs(others)}`;
  };

  return (
    <>
      <section className="px-4 pt-2">
        <h1 className="font-display text-3xl font-extrabold">{who === me ? "Tu viaje" : `El viaje de ${who}`}</h1>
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
    </>
  );
}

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
