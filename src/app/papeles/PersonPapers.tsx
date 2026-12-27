"use client";

// Los papeles de una persona: sus documentos y, en el orden del viaje, cada etapa con sus pasajes, alojamientos y entradas.
// Cada papel lleva al archivo en Drive o, si falta, a la carpeta donde se sube y a "Ya lo subí", para pegar el link ahí
// mismo. Lo que ya pasó queda plegado al final.
import { filesOf, folderOf, has, personPlan, shortDate, ticketCard, type Item, type Papeles, type Stage, type TicketOption } from "@/lib/papeles";
import { usePaperActions } from "./context";
import { AddExtra, ExtraRows } from "./Extras";
import { ACCESS, Btn, Dot, Due, Ext, Files, Stats, Title } from "./parts";
import { OtherStops } from "./Stops";

type Props = { items: Item[]; papeles: Papeles; options: TicketOption[]; members: string[]; member: string; mine: boolean; pending: string[]; today: string };

export function PersonPapers({ items, papeles, options, members, member, mine, pending, today }: Props) {
  const plan = personPlan(items, papeles, member);
  const personal = papeles.folders[`00 Personal/${member}`] ?? null;
  const ahead = plan.stages.filter((s) => s.to >= today);
  const past = plan.stages.filter((s) => s.to < today);
  const named = new RegExp(`(^|[^\\p{L}])${member}([^\\p{L}]|$)`, "u");
  const open = pending.filter((p) => named.test(p));

  return (
    <>
      <section className="px-4 pt-2">
        <h1 className="font-display text-3xl font-extrabold">{mine ? "Tus papeles" : `Los papeles de ${member}`}</h1>
        <Stats stats={plan.stats} tone="persona" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          {personal && (
            <a href={personal} target="_blank" rel="noreferrer" className="rounded-2xl bg-white py-3 text-center font-bold text-black">
              📁 {mine ? "Tu carpeta" : `Carpeta de ${member}`} ↗
            </a>
          )}
          <a href={papeles.root} target="_blank" rel="noreferrer" className="col-span-1 rounded-2xl bg-white/10 py-3 text-center font-semibold first:col-span-2">
            🗂️ Toda la carpeta ↗
          </a>
        </div>
        <AddExtra member={member} />
        <p className="mt-2 text-xs text-muted">{ACCESS}</p>
      </section>

      <section className="mx-4 mt-6">
        <h2 className="font-display text-lg font-bold">Documentos</h2>
        <p className="text-xs text-muted">Van en {mine ? "tu carpeta" : `la carpeta de ${member}`}: 00 Personal/{member}.</p>
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
          {plan.docs.map((it) => (
            <Row key={it.key} it={it} member={member} papeles={papeles} today={today} />
          ))}
        </ul>
      </section>

      {ahead.map((s) => (
        <StageCard key={`${s.folder}-${s.from}`} stage={s} member={member} papeles={papeles} today={today} />
      ))}

      {past.length > 0 && (
        <details className="mx-4 mt-6 rounded-3xl border border-line p-4">
          <summary className="cursor-pointer font-display text-lg font-bold">Ya pasó ({past.map((s) => s.place).join(", ")})</summary>
          {past.map((s) => (
            <StageCard key={`${s.folder}-${s.from}`} stage={s} member={member} papeles={papeles} today={today} inside />
          ))}
        </details>
      )}

      <OtherStops options={options} member={member} />

      {plan.others.length + plan.extras.length > 0 && (
        <section className="mx-4 mt-6">
          <h2 className="font-display text-lg font-bold">Otros papeles</h2>
          <Files files={plan.others} />
          <ExtraRows files={plan.extras} members={members} />
        </section>
      )}

      {open.length > 0 && (
        <section className="mx-4 mt-6 rounded-3xl border border-line p-4">
          <h2 className="font-display text-lg font-bold">Todavía no está en el viaje</h2>
          <p className="mt-1 text-sm text-muted">Cuando se defina, aparece acá con su papel.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {open.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function StageCard({ stage, member, papeles, today, inside }: { stage: Stage; member: string; papeles: Papeles; today: string; inside?: boolean }) {
  const url = papeles.folders[stage.folder] ?? papeles.root;
  const range = stage.from === stage.to ? shortDate(stage.from) : `${shortDate(stage.from)} al ${shortDate(stage.to)}`;
  return (
    <section className={inside ? "mt-4" : "mx-4 mt-6"}>
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">{stage.place}</h2>
          <p className="text-xs text-muted">
            {range} · carpeta {stage.folder}
          </p>
        </div>
        <a href={url} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-semibold text-muted">
          Abrir carpeta ↗
        </a>
      </div>
      <ul className="mt-2 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
        {stage.items.map((it) => (
          <Row key={it.key} it={it} member={member} papeles={papeles} today={today} />
        ))}
      </ul>
    </section>
  );
}

function Row({ it, member, papeles, today }: { it: Item; member: string; papeles: Papeles; today: string }) {
  const actions = usePaperActions();
  const ok = has(it, member);
  const skip = !ok ? it.skipped[member] : undefined;
  const folder = folderOf(papeles, it, member);
  return (
    <li className="flex gap-3 p-4">
      <span className="mt-0.5">
        <Dot status={ok ? "ok" : skip ? "no" : "falta"} />
      </span>
      <div className="min-w-0 flex-1">
        <Title it={it} />
        {it.detail && <div className="mt-0.5 text-sm text-muted">{it.detail}</div>}
        {ok ? (
          <>
            <Files files={filesOf(it, member)} />
            {actions && (
              <div className="mt-2">
                <Btn tone="quiet" onClick={() => actions.open(it, member, "link")}>
                  + Sumar otro link
                </Btn>
              </div>
            )}
          </>
        ) : skip ? (
          <div className="mt-1 text-sm text-muted">
            No hace falta: {skip}.{" "}
            {actions && (
              <Btn tone="quiet" onClick={() => actions.unskip(it, member)}>
                Deshacer
              </Btn>
            )}
          </div>
        ) : (
          <>
            {it.due && <Due due={it.due} today={today} />}
            {it.hint && <div className="mt-1 text-sm text-white/80">{it.hint}</div>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Ext href={folder.url} tone="upload">
                Subir a {folder.name}
              </Ext>
              {actions && (
                <Btn tone="main" onClick={() => actions.open(it, member, "link")}>
                  Ya lo subí
                </Btn>
              )}
              {it.buy && (
                <Ext href={it.buy} tone="buy">
                  Dónde se saca
                </Ext>
              )}
              {actions && (
                <Btn tone="quiet" onClick={() => actions.open(it, member, "skip")}>
                  No hace falta
                </Btn>
              )}
              <NoTicket it={it} />
            </div>
          </>
        )}
      </div>
    </li>
  );
}

// Una entrada que no lleva comprobante para nadie (la carta pedía reservar pero no hace falta): sale de la lista.
// Se vuelve a pedir desde "¿Otra parada lleva comprobante?".
export function NoTicket({ it }: { it: Item }) {
  const actions = usePaperActions();
  const card = ticketCard(it.key);
  if (!card || !actions) return null;
  return (
    <Btn tone="quiet" onClick={() => actions.need(card, false)}>
      No lleva comprobante
    </Btn>
  );
}
