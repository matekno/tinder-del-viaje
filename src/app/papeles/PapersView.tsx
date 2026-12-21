"use client";

// Papeles: lo de cada uno o lo de todos. Los archivos se suben a Drive; acá se ve qué hay, qué falta y dónde va cada cosa.
// Quién se mira queda en el link (?quien=todos, ?quien=Romi), para mandarlo por el grupo.
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { useMember } from "@/lib/client";
import { shortDate, type Item, type Papeles } from "@/lib/papeles";
import { cx } from "@/lib/ui";
import { GroupPapers } from "./GroupPapers";
import { PersonPapers } from "./PersonPapers";
import { todayIso } from "./parts";

const ALL = "todos";

type Props = { members: string[]; items: Item[]; papeles: Papeles; pending: string[] };

export function PapersView({ members, items, papeles, pending }: Props) {
  const member = useMember();
  // undefined: lo que diga el link, o si no la persona de este celu.
  const [picked, setPickedState] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    const q = new URLSearchParams(window.location.search).get("quien");
    return q === ALL || (q && members.includes(q)) ? q : undefined;
  });
  const [today] = useState(todayIso);
  if (member === undefined) return null;

  const me = member && members.includes(member) ? member : null;
  const who = picked ?? me ?? ALL;
  const pick = (m: string) => {
    setPickedState(m);
    const url = new URL(window.location.href);
    url.searchParams.set("quien", m);
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0 });
  };
  const chip = (on: boolean) => cx("flex h-9 shrink-0 items-center gap-2 rounded-full pr-3 text-sm font-semibold", on ? "bg-white text-black" : "bg-white/10");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-16">
      <PhoneHeader title="Papeles" back="/" member={member} members={members} />

      <div className="no-scrollbar sticky top-0 z-20 flex h-12 items-center gap-2 overflow-x-auto bg-bg px-4">
        <button onClick={() => pick(ALL)} className={cx(chip(who === ALL), "pl-3")}>
          👥 Todos
        </button>
        {members.map((m) => (
          <button key={m} onClick={() => pick(m)} className={cx(chip(who === m), "pl-1.5")}>
            <Avatar name={m} members={members} size="sm" /> {m}
          </button>
        ))}
      </div>

      {who === ALL ? (
        <GroupPapers items={items} papeles={papeles} members={members} today={today} onPick={pick} />
      ) : (
        <PersonPapers items={items} papeles={papeles} member={who} mine={who === me} pending={pending} today={today} />
      )}

      <p className="mt-6 px-6 text-center text-xs text-muted">
        Drive leído el {shortDate(papeles.updated)}. Si subiste algo y acá no aparece, avisale a Rapo para que lo sincronice.
      </p>
    </main>
  );
}
