"use client";

// Papeles: lo de cada uno o lo de todos. Los archivos se suben a Drive; acá se ve qué hay, qué falta y dónde va cada cosa,
// y cada uno pega el link de lo que subió (o marca que no le hace falta). Quién se mira queda en el link
// (?quien=todos, ?quien=Romi), para mandarlo por el grupo.
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { useMember } from "@/lib/client";
import { shortDate, type Item, type Papeles, type TicketOption } from "@/lib/papeles";
import { cx } from "@/lib/ui";
import { PaperActions } from "./actions";
import { GroupPapers } from "./GroupPapers";
import { PersonPapers } from "./PersonPapers";
import { todayIso } from "./parts";

const ALL = "todos";

type Props = { members: string[]; items: Item[]; papeles: Papeles; options: TicketOption[]; pending: string[] };

export function PapersView({ members, items, papeles, options, pending }: Props) {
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

      <PaperActions me={me} members={members} items={items} papeles={papeles}>
        {who === ALL ? (
          <GroupPapers items={items} papeles={papeles} options={options} members={members} today={today} onPick={pick} />
        ) : (
          <PersonPapers items={items} papeles={papeles} options={options} members={members} member={who} mine={who === me} pending={pending} today={today} />
        )}
      </PaperActions>

      <p className="mt-6 px-6 text-center text-xs text-muted">
        Si subiste algo a Drive, tocá &quot;Ya lo subí&quot; y pegá el link: aparece al instante para todos. Lo demás sale de leer la carpeta el{" "}
        {shortDate(papeles.updated)}.
      </p>
    </main>
  );
}
