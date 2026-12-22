"use client";

// Los paneles del editor: el detalle de un bloque (con los botones para cambiarlo), lo que quedó afuera y el registro.
// Se usan al costado de la agenda en computadora y como hoja desde abajo en el teléfono.
import { useMemo, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Avatar } from "@/components/Avatar";
import { INFO_DOT, InfoButton, useCardInfo } from "@/components/CardInfo";
import { Photo } from "@/components/Photo";
import {
  LUNCH,
  SNAP,
  absence,
  availOf,
  cardOf,
  check,
  goers,
  invited,
  minutesFor,
  nameOf,
  newLunch,
  newOwn,
  newVisit,
  patch,
  room,
  roomLabel,
  swapDays,
  placed,
  unplaced,
  variantFor,
  variantMinutes,
  type Block,
  type Ctx,
  type LogEntry,
  type LunchSize,
} from "@/lib/draft";
import { fmt } from "@/lib/itinerary";
import { KIND } from "@/lib/itineraryPdf";
import { BLOCK_NOTE_MAX, CARD_NOTE_MAX, cleanNote } from "@/lib/notes";
import type { Fixed } from "@/lib/schedule";
import type { Card } from "@/lib/types";
import { CATEGORY, cx, joinEs, minutesLabel, money } from "@/lib/ui";
import { blockTitle, dayShort } from "./Agenda";
import { NoteField, type NoteSave } from "./Notes";

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export type Apply = (text: string, fn: (blocks: Block[]) => Block[]) => void;

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mt-3">
    <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">{title}</div>
    {children}
  </div>
);

const Chip = ({ on, onClick, disabled, children, title }: { on?: boolean; onClick?: () => void; disabled?: boolean; children: ReactNode; title?: string }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={cx("rounded-full px-2.5 py-1 text-xs font-semibold disabled:opacity-50", on ? "bg-white text-black" : "bg-white/10")}
  >
    {children}
  </button>
);

const Step = ({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="h-8 w-11 rounded-xl bg-white/10 text-sm font-bold disabled:opacity-40">
    {children}
  </button>
);

export function ago(iso: string) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "recién" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
}

type InspectorProps = {
  ctx: Ctx;
  members: string[];
  blocks: Block[];
  block: Block;
  viewer: string | null;
  readOnly: boolean;
  apply: Apply;
  saveCardNote: (card: string, text: string, base: string) => ReturnType<NoteSave>;
  onClose: () => void;
};

export function Inspector({ ctx, members, blocks, block: b, viewer, readOnly, apply, saveCardNote, onClose }: InspectorProps) {
  const openCard = useCardInfo();
  const r = cardOf(ctx, b);
  const name = nameOf(ctx, b);
  const len = minutesFor(ctx, b, viewer);
  const own = viewer ? b.options?.[viewer] : undefined;
  const warnings = check(ctx, blocks, b, viewer);
  const inv = invited(ctx, b);
  const can = goers(ctx, b);
  const set = (text: string, fn: (x: Block) => Block) => apply(text, (bs) => patch(bs, b.id, fn));
  const [from, to] = ctx.axis;
  const remove = () => {
    apply(`sacó ${name}`, (bs) => bs.filter((x) => x.id !== b.id));
    onClose();
  };
  // Hacer lugar: si se pisa con lo que tiene alrededor, o si quedó un hueco antes de lo que sigue.
  const [push, pull] = useMemo(() => {
    if (readOnly) return [null, null];
    const now = room(ctx, blocks, b.id, viewer);
    return [now, now ? null : room(ctx, blocks, b.id, viewer, true)];
  }, [ctx, blocks, b.id, viewer, readOnly]);
  const makeRoom = (wide: boolean) => apply(`hizo lugar para ${name}`, (bs) => room(ctx, bs, b.id, viewer, wide)?.blocks ?? bs);

  // La duración: mirando el plan de una persona se cambia la suya; si no, la del bloque.
  const setMinutes = (minutes: number) =>
    viewer
      ? set(`puso ${minutesLabel(minutes)} para ${viewer} en ${name}`, (x) => ({ ...x, options: { ...x.options, [viewer]: { ...x.options?.[viewer], minutes } } }))
      : set(`cambió la duración de ${name} a ${minutesLabel(minutes)}`, (x) => ({ ...x, minutes, manual: true }));
  const setVariant = (id: string, label: string) => {
    if (!r) return;
    if (viewer)
      return set(`${viewer} va a ${name} con «${label}»`, (x) => {
        const options = { ...x.options };
        if (id === (x.variant ?? null)) delete options[viewer];
        else options[viewer] = { variant: id };
        return { ...x, options: Object.keys(options).length ? options : undefined };
      });
    set(`cambió ${name} a «${label}» (${minutesLabel(variantMinutes(r, id))})`, (x) => ({ ...x, variant: id, minutes: variantMinutes(r, id), manual: false }));
  };
  // La nota de este bloque es parte del borrador: se deshace y queda en el registro como cualquier cambio.
  const saveNote: NoteSave = (text) => {
    const note = cleanNote(text, BLOCK_NOTE_MAX);
    if (note === (b.note ?? "")) return { ok: true };
    apply(note ? (b.note ? `cambió la nota de ${name}` : `anotó algo en ${name}`) : `borró la nota de ${name}`, (bs) =>
      bs.some((x) => x.id === b.id) ? patch(bs, b.id, (x) => ({ ...x, note: note || undefined })) : bs,
    );
    return { ok: true };
  };
  const cardNote = r ? ctx.notes[r.card.id] : undefined;
  const hasNotes = !!b.note || !!cardNote;

  const toggle = (m: string) =>
    set(`cambió quiénes van a ${name}`, (x) => {
      if (x.who) {
        const who = x.who.includes(m) ? x.who.filter((p) => p !== m) : ctx.members.filter((p) => x.who!.includes(p) || p === m);
        return { ...x, who: who.length === ctx.members.length ? null : who, out: undefined };
      }
      const out = x.out?.includes(m) ? x.out.filter((p) => p !== m) : [...(x.out ?? []), m];
      return { ...x, out: out.length ? out : undefined };
    });

  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg font-extrabold leading-tight">{blockTitle(ctx, b)}</div>
          <div className="mt-0.5 text-xs text-muted">
            {dayShort(ctx, b.date)} · {fmt(b.start)} a {fmt(b.start + len)} · {minutesLabel(len)}
            {viewer ? ` · plan de ${viewer}` : ""}
          </div>
        </div>
        {!readOnly && (
          <button type="button" onClick={remove} className="h-8 shrink-0 rounded-full bg-no/15 px-3 text-xs font-bold text-[#ff8fa3]" title="Sacar del plan (o la tecla Supr)">
            🗑 Sacar
          </button>
        )}
        <button type="button" onClick={onClose} className="h-8 w-8 shrink-0 rounded-full bg-white/10" aria-label="Cerrar">
          ✕
        </button>
      </div>

      {r && (
        <button type="button" onClick={() => openCard(r.card)} className="mt-3 flex w-full items-center gap-2.5 rounded-2xl bg-white/5 p-1.5 pr-3 text-left hover:bg-white/10">
          <Photo card={r.card} collage={false} emojiSize="text-2xl" className="h-12 w-16 shrink-0 overflow-hidden rounded-xl" />
          <span className="min-w-0 flex-1 text-xs">
            <b className="block text-sm">Ver foto e info</b>
            <span className="line-clamp-2 text-muted">{r.card.tagline}</span>
          </span>
          <span className={cx(INFO_DOT, "h-6 w-6 bg-white/15 text-sm")}>i</span>
        </button>
      )}

      {push && (
        <button type="button" onClick={() => makeRoom(false)} className="mt-3 w-full rounded-2xl bg-accent px-3 py-2 text-left text-sm font-bold">
          ↕ Hacer lugar
          <span className="block text-xs font-normal opacity-90">{capital(roomLabel(push))}. Lo que tiene hora fija no se toca.</span>
        </button>
      )}
      {pull && (
        <button type="button" onClick={() => makeRoom(true)} className="mt-3 w-full rounded-2xl bg-white/10 px-3 py-2 text-left text-sm font-semibold">
          ⤒ Cerrar el hueco que sigue
          <span className="block text-xs font-normal text-muted">{capital(roomLabel(pull))}.</span>
        </button>
      )}

      {warnings.length > 0 && (
        <ul className="mt-3 space-y-1">
          {warnings.map((w, i) => (
            <li key={i} className={cx("rounded-xl px-2.5 py-1.5 text-xs font-semibold", w.level === "no" ? "bg-no/15 text-[#ff8fa3]" : "bg-must/15 text-must")}>
              ⚠ {w.text}
            </li>
          ))}
        </ul>
      )}

      {b.kind === "propio" && (
        <Section title="Qué es">
          <input
            defaultValue={b.title ?? ""}
            key={b.id}
            disabled={readOnly}
            maxLength={60}
            placeholder="Por ejemplo: siesta, compras, tiempo libre"
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (title !== (b.title ?? "")) set(`le puso «${title || "Bloque propio"}» a un bloque propio`, (x) => ({ ...x, title }));
            }}
            className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-white/40"
          />
        </Section>
      )}

      {(!readOnly || hasNotes) && (
        <Section title="Notas">
          <div className="flex flex-wrap gap-1.5">
            <NoteField
              icon="📝"
              title="Solo en este borrador"
              add="En este borrador"
              value={b.note ?? ""}
              placeholder="Algo para este plan: dónde se encuentran, qué llevar, quién compra las entradas…"
              max={BLOCK_NOTE_MAX}
              readOnly={readOnly}
              save={saveNote}
            />
            {r && (
              <NoteField
                icon="📌"
                title="En todos los planes"
                hint={`va con ${r.card.name} en cualquier borrador y en la recomendación`}
                add="En todos los planes"
                value={cardNote?.text ?? ""}
                meta={cardNote ? `${cardNote.by ?? "Alguien"} · ${ago(cardNote.at)}` : undefined}
                placeholder="Lo que sirve siempre: la reserva, a qué entrada ir, un dato, un link…"
                max={CARD_NOTE_MAX}
                readOnly={readOnly}
                save={(text, base) => saveCardNote(r.card.id, text, base)}
              />
            )}
          </div>
        </Section>
      )}

      <Section title="Día y hora">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={b.date}
            disabled={readOnly}
            onChange={(e) => set(`movió ${name} al ${dayShort(ctx, e.target.value)}`, (x) => ({ ...x, date: e.target.value }))}
            className="h-8 rounded-xl border border-line bg-bg px-2 text-sm"
          >
            {ctx.city.days.map((d) => (
              <option key={d.date} value={d.date}>
                {dayShort(ctx, d.date)}
              </option>
            ))}
          </select>
          <Step disabled={readOnly || b.start - SNAP < from} onClick={() => set(`movió ${name} a las ${fmt(b.start - SNAP)}`, (x) => ({ ...x, start: x.start - SNAP }))}>
            −15
          </Step>
          <span className="w-12 text-center text-sm font-bold tabular-nums">{fmt(b.start)}</span>
          <Step disabled={readOnly || b.start + SNAP >= to} onClick={() => set(`movió ${name} a las ${fmt(b.start + SNAP)}`, (x) => ({ ...x, start: x.start + SNAP }))}>
            +15
          </Step>
        </div>
      </Section>

      {b.kind === "almuerzo" && (
        <Section title="Qué almuerzo">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(LUNCH) as LunchSize[]).map((k) => (
              <Chip
                key={k}
                on={b.size === k && b.minutes === LUNCH[k].minutes}
                disabled={readOnly}
                title={LUNCH[k].hint}
                onClick={() => set(`pasó el almuerzo del ${dayShort(ctx, b.date)} a ${LUNCH[k].label.toLowerCase()}`, (x) => ({ ...x, size: k, minutes: LUNCH[k].minutes, manual: false }))}
              >
                {LUNCH[k].label} · {minutesLabel(LUNCH[k].minutes)}
              </Chip>
            ))}
          </div>
        </Section>
      )}

      {r && (r.card.variants?.length ?? 0) > 0 && (
        <Section title={viewer ? `La opción de ${viewer}` : "Opción del grupo"}>
          <div className="space-y-1.5">
            {r.card.variants!.map((v) => {
              const votes = r.variants.find((x) => x.id === v.id)?.names ?? [];
              const on = variantFor(b, viewer) === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={readOnly}
                  onClick={() => setVariant(v.id, v.label)}
                  className={cx("flex w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs", on ? "border-white bg-white/10" : "border-line")}
                >
                  <span className="min-w-0 flex-1">
                    <b>{v.label}</b>
                    <span className="text-muted">
                      {" "}
                      · {minutesLabel(v.duration.minutes)}
                      {v.price.amount ? ` · ${money(v.price.amount, v.price.currency)}` : " · gratis"}
                    </span>
                  </span>
                  <span className="inline-flex -space-x-1.5">
                    {votes.map((m) => (
                      <Avatar key={m} name={m} members={members} size="sm" className="!h-5 !w-5 !text-[9px]" ring />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          {viewer && own && (
            <button type="button" disabled={readOnly} className="mt-1.5 text-xs font-semibold text-sky-300" onClick={() => set(`${viewer} vuelve a la opción del grupo en ${name}`, (x) => ({ ...x, options: without(x.options, viewer) }))}>
              ↩ Volver a la opción del grupo
            </button>
          )}
        </Section>
      )}

      <Section title={viewer ? `Cuánto se queda ${viewer}` : "Duración"}>
        <div className="flex items-center gap-2">
          <Step disabled={readOnly || len <= SNAP} onClick={() => setMinutes(len - SNAP)}>
            −15
          </Step>
          <span className="w-16 text-center text-sm font-bold">{minutesLabel(len)}</span>
          <Step disabled={readOnly || b.start + len + SNAP > to} onClick={() => setMinutes(len + SNAP)}>
            +15
          </Step>
          {!viewer && b.manual && <span className="text-xs text-muted">a mano</span>}
          {viewer && !own && <span className="text-xs text-muted">como el grupo</span>}
        </div>
      </Section>

      {b.kind === "visita" && !viewer && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!b.lunch}
            disabled={readOnly}
            onChange={(e) => set(e.target.checked ? `marcó que se almuerza en ${name}` : `desmarcó el almuerzo en ${name}`, (x) => ({ ...x, lunch: e.target.checked || undefined }))}
          />
          🍽️ Se almuerza acá (no hace falta otro almuerzo)
        </label>
      )}

      {viewer ? (
        ctx.members.includes(viewer) && (
          <Section title={`¿Va ${viewer}?`}>
            <div className="flex flex-wrap items-center gap-2">
              <Chip on={inv.includes(viewer)} disabled={readOnly} onClick={() => !inv.includes(viewer) && toggle(viewer)}>
                Sí, va
              </Chip>
              <Chip on={!inv.includes(viewer)} disabled={readOnly} onClick={() => inv.includes(viewer) && toggle(viewer)}>
                No va a esto
              </Chip>
            </div>
            {inv.includes(viewer) && !can.includes(viewer) && <p className="mt-1.5 text-xs text-must">⚠ {capital(absence(availOf(ctx, b.date, viewer), b.start, b.start + len) ?? "")}.</p>}
          </Section>
        )
      ) : (
        <Section title={b.who ? "Plan de subgrupo: quiénes van" : "Quiénes van"}>
          <div className="flex flex-wrap gap-1.5">
            {ctx.members.map((m) => {
              const goes = inv.includes(m);
              const why = goes ? absence(availOf(ctx, b.date, m), b.start, b.start + minutesFor(ctx, b, m)) : null;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={readOnly}
                  onClick={() => toggle(m)}
                  title={why ? `${m} no puede: ${why}` : goes ? `${m} va` : `${m} no va`}
                  className={cx("flex items-center gap-1 rounded-full py-0.5 pl-0.5 pr-2 text-xs font-semibold", goes ? (why ? "bg-must/20 text-must" : "bg-white/15") : "bg-white/5 text-muted line-through")}
                >
                  <Avatar name={m} members={members} size="sm" className={cx("!h-5 !w-5 !text-[9px]", !goes && "opacity-40")} />
                  {m}
                  {why ? " ⚠" : ""}
                </button>
              );
            })}
          </div>
          {b.who && (
            <button type="button" disabled={readOnly} className="mt-1.5 text-xs font-semibold text-sky-300" onClick={() => set(`pasó ${name} a todo el grupo`, (x) => ({ ...x, who: null, out: undefined }))}>
              Pasarlo a todo el grupo
            </button>
          )}
          {inv.some((m) => !can.includes(m)) && can.length > 0 && <p className="mt-1.5 text-xs text-muted">Con ⚠ los que a esa hora no están (pasá el mouse para ver por qué).</p>}
        </Section>
      )}

      {r && (
        <p className="mt-3 text-xs text-muted">
          <span className="rounded-full px-1.5 py-0.5 font-semibold" style={{ background: CATEGORY[r.category].color + "26", color: CATEGORY[r.category].color }}>
            {CATEGORY[r.category].label}
          </span>{" "}
          ♥ {r.likes}
          {r.likers.length ? ` · ${joinEs(r.likers)}` : ""}
          {r.card.booking?.required ? " · hay que reservar" : ""}
        </p>
      )}

    </div>
  );
}

function without(options: Block["options"], m: string): Block["options"] {
  const rest = { ...options };
  delete rest[m];
  return Object.keys(rest).length ? rest : undefined;
}

// Un traslado del viaje: no se edita acá, pero se explica de dónde sale cada hora.
export function FixedInfo({ fixed, onClose }: { fixed: Fixed; onClose: () => void }) {
  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg font-extrabold leading-tight">🔒 {fixed.title}</div>
          <div className="mt-0.5 text-xs text-muted">Sale del viaje cargado: no se mueve desde el itinerario.</div>
        </div>
        <button type="button" onClick={onClose} className="h-8 w-8 shrink-0 rounded-full bg-white/10" aria-label="Cerrar">
          ✕
        </button>
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {fixed.items.map((it) => (
          <li key={it.start} className="flex gap-2">
            <span className="w-24 shrink-0 tabular-nums text-muted">
              {fmt(it.start)}–{fmt(it.end)}
            </span>
            <span>
              {it.icon} {it.label}
            </span>
          </li>
        ))}
      </ul>
      <Section title="Cómo se calcula">
        <ul className="space-y-1 text-xs text-muted">
          {fixed.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

type AddProps = {
  ctx: Ctx;
  blocks: Block[];
  viewer: string | null;
  // En computadora se arrastra hasta el día y la hora; en el teléfono se toca y va al día elegido.
  onGrab?: (e: ReactPointerEvent, block: Block, label: string) => void;
  onPick?: (block: Block) => void;
  date: string;
  hint?: string; // si hay un hueco elegido en la agenda: dónde cae lo que se toque
};

export function AddPanel({ ctx, blocks, viewer, onGrab, onPick, date, hint }: AddProps) {
  const left = unplaced(ctx, blocks);
  const again = placed(ctx, blocks);
  const quorum = left.filter((r) => r.category === "total" || r.category === "match");
  const rest = left.filter((r) => !quorum.includes(r));
  const item = (key: string, block: () => Block, label: string, sub: string, color: string, info?: Card) => (
    <div
      key={key}
      role="button"
      tabIndex={0}
      onPointerDown={onGrab ? (e) => onGrab(e, block(), label) : undefined}
      onClick={onPick ? () => onPick(block()) : undefined}
      className={cx("flex touch-none select-none items-center gap-2 rounded-xl border border-l-[3px] border-line bg-surface-2 px-2.5 py-1.5 text-xs", onGrab ? "cursor-grab active:cursor-grabbing" : "cursor-pointer")}
      style={{ borderLeftColor: color }}
    >
      <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
      <span className="shrink-0 text-muted">{sub}</span>
      {info && <InfoButton card={info} className={onGrab ? "h-5 w-5 text-xs" : "h-8 w-8 text-base"} />}
    </div>
  );
  const card = (r: (typeof left)[number], prefix = "") =>
    item(prefix + r.card.id, () => newVisit(ctx, r.card.id, date, 0, viewer), `${r.card.emoji} ${r.card.name}`, `♥ ${r.likes} · ${minutesLabel(variantMinutes(r, r.topVariant))}`, CATEGORY[r.category].color, r.card);

  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <div className="font-display text-lg font-extrabold">＋ Agregar</div>
      {hint ? (
        <p className="mt-1 rounded-xl bg-accent/15 px-2.5 py-1.5 text-xs font-semibold text-accent">{hint}</p>
      ) : (
        <p className="mt-0.5 text-xs text-muted">{onGrab ? "Arrastrá al día y la hora, o tocá primero un hueco de la agenda y después lo que quieras sumar." : `Tocá para sumarlo el ${dayShort(ctx, date)}.`}</p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {item("almuerzo", () => newLunch(date, 0), "🍽️ Almuerzo", "1 h", "#5f7f6b")}
        {item("propio", () => newOwn(date, 0), "✏️ Bloque propio", "1 h", "#4a7fb5")}
      </div>
      {quorum.length > 0 && (
        <Section title={`Del grupo, quedó afuera (${quorum.length})`}>
          <div className="space-y-1.5">{quorum.map((r) => card(r))}</div>
        </Section>
      )}
      {rest.length > 0 && (
        <Section title={`Sin quórum (${rest.length})`}>
          <div className="space-y-1.5">{rest.map((r) => card(r))}</div>
        </Section>
      )}
      {!left.length && <p className="mt-3 text-xs text-muted">Todo lo que tuvo algún voto ya está en el plan.</p>}
      {again.length > 0 && (
        // Plegado para no llenar el panel: sirve para poner un lugar otra vez, por ejemplo otro día para los que no estaban.
        <details className="mt-3">
          <summary className="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-muted">Ya está en el plan: ponerlo otra vez ({again.length})</summary>
          <div className="mt-1.5 space-y-1.5">{again.map((r) => card(r, "otra-"))}</div>
        </details>
      )}
    </div>
  );
}

// Intercambiar un día con otro: muestra, para cada día posible, qué se movería y qué se queda (y por qué) antes de hacerlo.
export function SwapDialog({ ctx, blocks, date, onPick, onClose }: { ctx: Ctx; blocks: Block[]; date: string; onPick: (other: string) => void; onClose: () => void }) {
  const options = useMemo(() => ctx.city.days.filter((d) => d.date !== date).map((d) => ({ d, swap: swapDays(ctx, blocks, date, d.date) })), [ctx, blocks, date]);
  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-line bg-surface p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 font-display text-xl font-extrabold">⇄ Intercambiar el {dayShort(ctx, date)} con…</h3>
          <button type="button" onClick={onClose} className="h-8 w-8 shrink-0 rounded-full bg-white/10" aria-label="Cerrar">
            ✕
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">
          Cada cosa pasa al otro día a la misma hora. Se queda donde está lo que tiene día fijo, lo que ese día no abre y lo que cae fuera del horario del grupo (antes de llegar o
          después de salir para un traslado).
        </p>
        <div className="mt-3 space-y-2">
          {options.map(({ d, swap }) => (
            <button
              key={d.date}
              type="button"
              disabled={!swap.moved}
              onClick={() => onPick(d.date)}
              className="w-full rounded-2xl border border-line bg-surface-2 p-3 text-left hover:border-white/40 disabled:opacity-50"
            >
              <div className="flex items-baseline gap-2">
                <b className="text-base capitalize">{dayShort(ctx, d.date)}</b>
                <span className="text-xs text-muted">{(KIND[d.kind] ?? d.kind).toLowerCase()}</span>
                <span className="flex-1" />
                <span className={cx("text-xs font-semibold", !swap.moved ? "text-muted" : swap.stay.length ? "text-must" : "text-si")}>
                  {!swap.moved ? "no hay nada que se pueda pasar" : swap.stay.length ? `se mueven ${swap.moved} · se quedan ${swap.stay.length}` : `se mueve todo (${swap.moved})`}
                </span>
              </div>
              {swap.moved > 0 && swap.stay.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-xs text-muted">
                  {swap.stay.slice(0, 4).map((x, i) => (
                    <li key={i}>
                      🔒 <b className="text-white/80">{capital(x.name)}</b> se queda el {dayShort(ctx, x.date)} ({x.why})
                    </li>
                  ))}
                  {swap.stay.length > 4 && <li>…y {swap.stay.length - 4} más</li>}
                </ul>
              )}
              {swap.moved > 0 && swap.bad.length > 0 && (
                <div className="mt-1.5 text-xs font-semibold text-[#ff8fa3]">
                  ⚠ {swap.bad.length === 1 ? "Quedaría 1 cosa" : `Quedarían ${swap.bad.length} cosas`} en rojo para acomodar: {swap.bad.slice(0, 3).join(", ")}
                  {swap.bad.length > 3 ? "…" : ""}
                </div>
              )}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">Si no te convence, se deshace con ↩ Deshacer.</p>
      </div>
    </div>
  );
}

export function LogPanel({ log, members }: { log: LogEntry[]; members: string[] }) {
  if (!log.length) return null;
  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <div className="font-display text-lg font-extrabold">🕓 Últimos cambios</div>
      <ul className="mt-2 space-y-1.5 text-xs">
        {log.slice(0, 12).map((l, i) => (
          <li key={i} className="flex items-start gap-1.5">
            {l.by ? <Avatar name={l.by} members={members} size="sm" className="!h-4 !w-4 !text-[8px]" /> : <span className="h-4 w-4 shrink-0 rounded-full bg-white/10" />}
            <span className="min-w-0 flex-1">
              <b>{l.by ?? "Alguien"}</b> {l.text} <span className="text-muted">· {ago(l.at)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
