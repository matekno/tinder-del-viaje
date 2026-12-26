"use client";

// Los papeles de todos: la tabla de documentos (cada uno sube los suyos) y, carpeta por carpeta como en Drive, cada
// pasaje, alojamiento y entrada con quiénes lo necesitan, qué está subido y a quién le falta. Lo que falta se resuelve
// ahí mismo: "Ya lo subí" para pegar el link, o "No hace falta". Arriba, lo que falta listo para mandar al grupo.
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { folderOf, groupPlan, has, missing, missingText, people, type Item, type Papeles, type TicketOption } from "@/lib/papeles";
import { joinEs } from "@/lib/ui";
import { usePaperActions } from "./context";
import { AddExtra, ExtraRows } from "./Extras";
import { ACCESS, Btn, Dot, Ext, Files, Stats, Title, type Status } from "./parts";
import { NoTicket } from "./PersonPapers";
import { OtherStops } from "./Stops";

type Props = { items: Item[]; papeles: Papeles; options: TicketOption[]; members: string[]; today: string; onPick: (m: string) => void };

export function GroupPapers({ items, papeles, options, members, today, onPick }: Props) {
  const plan = groupPlan(items, papeles);
  const everyone = (list: string[]) => people(list, members, joinEs);

  return (
    <>
      <section className="px-4 pt-2">
        <h1 className="font-display text-3xl font-extrabold">Los papeles de todos</h1>
        <Stats stats={plan.stats} tone="grupo" />
        <Share items={items} members={members} today={today} />
        <a href={papeles.root} target="_blank" rel="noreferrer" className="mt-2 block rounded-2xl bg-white/10 py-3 text-center font-semibold">
          🗂️ Toda la carpeta ↗
        </a>
        <AddExtra member={null} />
        <p className="mt-2 text-xs text-muted">{ACCESS}</p>
      </section>

      <section className="mx-4 mt-6">
        <h2 className="font-display text-lg font-bold">Documentos</h2>
        <p className="text-xs text-muted">Cada uno sube los suyos a su carpeta, en 00 Personal. Tocá un ! para pegar el link; los demás casilleros abren la carpeta.</p>
        <div className="mt-2 overflow-hidden rounded-3xl border border-line bg-surface p-3">
          <div className="grid items-center gap-y-2" style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${members.length}, 2.1rem)` }}>
            <span />
            {members.map((m) => (
              <button key={m} onClick={() => onPick(m)} className="flex justify-center" aria-label={`Ver los papeles de ${m}`}>
                <Avatar name={m} members={members} size="sm" />
              </button>
            ))}
            {plan.docs.map((it) => (
              <DocRow key={it.key} it={it} members={members} papeles={papeles} />
            ))}
          </div>
        </div>
      </section>

      {plan.sections.map((s) => (
        <section key={s.folder} className="mx-4 mt-6">
          <div className="flex items-end justify-between gap-2">
            <h2 className="font-display text-lg font-bold">{s.folder}</h2>
            <a href={s.url} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-semibold text-muted">
              Abrir carpeta ↗
            </a>
          </div>
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
            {s.items.map((it) => (
              <GroupRow key={it.key} it={it} papeles={papeles} everyone={everyone} />
            ))}
          </ul>
        </section>
      ))}

      <OtherStops options={options} member={null} />

      {plan.extras.length > 0 && (
        <section className="mx-4 mt-6">
          <h2 className="font-display text-lg font-bold">Otros papeles</h2>
          <ExtraRows files={plan.extras} members={members} />
        </section>
      )}
    </>
  );
}

function DocRow({ it, members, papeles }: { it: Item; members: string[]; papeles: Papeles }) {
  const actions = usePaperActions();
  return (
    <>
      <span className="truncate pr-2 text-sm font-semibold">{it.short}</span>
      {members.map((m) => {
        if (!it.who.includes(m)) return <span key={m} className="text-center text-muted" aria-label={`${m}: no le toca`}>·</span>;
        const status: Status = has(it, m) ? "ok" : it.skipped[m] ? "no" : "falta";
        const label = `${it.short} de ${m}: ${status === "ok" ? "está" : status === "no" ? "no hace falta" : "falta"}`;
        // Lo que falta se carga ahí mismo; lo demás abre la carpeta de la persona.
        if (status === "falta" && actions)
          return (
            <button key={m} type="button" onClick={() => actions.open(it, m, "link")} className="flex justify-center" aria-label={`${label}. Cargar el link`}>
              <Dot status={status} label={label} />
            </button>
          );
        return (
          <a key={m} href={folderOf(papeles, it, m).url} target="_blank" rel="noreferrer" className="flex justify-center">
            <Dot status={status} label={label} />
          </a>
        );
      })}
    </>
  );
}

function GroupRow({ it, papeles, everyone }: { it: Item; papeles: Papeles; everyone: (list: string[]) => string }) {
  const actions = usePaperActions();
  const need = it.who.filter((m) => !it.skipped[m]);
  const lack = missing(it);
  const status: Status = !need.length ? "no" : !lack.length ? "ok" : lack.length < need.length ? "parte" : "falta";
  const folder = folderOf(papeles, it, null);
  return (
    <li className="flex gap-3 p-4">
      <span className="mt-0.5">
        <Dot status={status} />
      </span>
      <div className="min-w-0 flex-1">
        <Title it={it} />
        <div className="mt-0.5 text-sm text-muted">
          {[it.detail, `para ${everyone(it.who)}`].filter(Boolean).join(" · ")}
        </div>
        <Files files={it.files} everyone={need} />
        {lack.length > 0 ? (
          <>
            <div className="mt-2 text-sm font-semibold text-must">{lack.length === need.length ? "Falta" : `Falta para ${joinEs(lack)}`}</div>
            {it.hint && <div className="mt-0.5 text-sm text-white/80">{it.hint}</div>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Ext href={folder.url} tone="upload">
                Subir a {folder.name}
              </Ext>
              {actions && (
                <Btn tone="main" onClick={() => actions.open(it, null, "link")}>
                  Ya lo subí
                </Btn>
              )}
              {it.buy && (
                <Ext href={it.buy} tone="buy">
                  Dónde se saca
                </Ext>
              )}
              {actions && (
                <Btn tone="quiet" onClick={() => actions.open(it, null, "skip")}>
                  No hace falta
                </Btn>
              )}
              <NoTicket it={it} />
            </div>
          </>
        ) : (
          need.length > 0 &&
          actions && (
            <div className="mt-2">
              <Btn tone="quiet" onClick={() => actions.open(it, null, "link")}>
                + Sumar otro link
              </Btn>
            </div>
          )
        )}
        {need.length < it.who.length && (
          <ul className="mt-2 space-y-0.5 text-xs text-muted">
            {it.who
              .filter((m) => it.skipped[m])
              .map((m) => (
                <li key={m}>
                  {m} no lo necesita: {it.skipped[m]}.{" "}
                  {actions && (
                    <Btn tone="quiet" onClick={() => actions.unskip(it, m)}>
                      Deshacer
                    </Btn>
                  )}
                </li>
              ))}
          </ul>
        )}
      </div>
    </li>
  );
}

// Lo que falta, armado para pegar en el grupo: se manda por WhatsApp o se copia.
function Share({ items, members, today }: { items: Item[]; members: string[]; today: string }) {
  const [copied, setCopied] = useState(false);
  const text = missingText(items, members, today, `${window.location.origin}/papeles`);
  return (
    <div className="mt-3">
      <div className="grid grid-cols-2 gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="rounded-2xl bg-si py-3 text-center font-bold text-black">
          📲 Mandar al grupo ↗
        </a>
        <button
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          className="rounded-2xl bg-white py-3 font-bold text-black"
        >
          {copied ? "Copiado ✓" : "Copiar el mensaje"}
        </button>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted">Ver el mensaje con lo que falta</summary>
        <pre className="mt-2 whitespace-pre-wrap rounded-2xl bg-surface p-3 font-sans text-xs text-white/80">{text}</pre>
      </details>
    </div>
  );
}
