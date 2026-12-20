"use client";

// El editor de un borrador: agenda con arrastrar y estirar en computadora, lista con botones en el teléfono.
// Cada cambio se guarda solo. Si otro guardó en el medio no se pisa nada: se avisa y se elige qué hacer.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Avatar } from "@/components/Avatar";
import { Toast } from "@/components/Toast";
import { getJSON, sendJSON } from "@/lib/client";
import { SNAP, fitStart, nameOf, newLunch, newOwn, newVisit, patch, room, roomLabel, snap, stamp, swapDays, toItinerary, type Block, type Ctx, type Draft, type DraftMeta, type LogEntry } from "@/lib/draft";
import { fmt } from "@/lib/itinerary";
import { KIND, dateLabel } from "@/lib/itineraryPdf";
import type { CityId, Trip } from "@/lib/types";
import { cx, minutesLabel } from "@/lib/ui";
import { Agenda, blockTitle, dayShort } from "./Agenda";
import { AddPanel, FixedInfo, Inspector, LogPanel, SwapDialog, ago, type Apply } from "./BlockPanel";
import { DayMap, StopList } from "./DayMap";
import { DraftList } from "./DraftList";
import { DayImage, DownloadAll } from "./Downloads";
import type { NoteSave } from "./Notes";

type At = { date: string; start: number };
type Drag =
  | { kind: "move"; id: string; grab: number; moved: boolean; at: At | null; over: boolean }
  | { kind: "resize"; top: boolean; id: string; date: string; start: number; minutes: number; moved: boolean }
  | { kind: "new"; block: Block; label: string; grab: number; moved: boolean; at: At | null; over: boolean };

// Cómo queda el plan con lo que se está arrastrando (lo mismo que se guarda al soltar).
function withDrag(blocks: Block[], d: Drag | null, viewer: string | null): Block[] {
  if (!d?.moved) return blocks;
  if (d.kind === "resize")
    return patch(blocks, d.id, (b) =>
      viewer ? { ...b, options: { ...b.options, [viewer]: { ...b.options?.[viewer], minutes: d.minutes } } } : { ...b, start: d.start, minutes: d.minutes, manual: b.manual || d.minutes !== b.minutes },
    );
  if (d.kind === "move") return d.over ? blocks.filter((b) => b.id !== d.id) : d.at ? patch(blocks, d.id, (b) => ({ ...b, ...d.at })) : blocks;
  return d.at ? [...blocks, { ...d.block, ...d.at }] : blocks;
}

type Props = {
  trip: Trip;
  city: CityId;
  ctx: Ctx;
  member: string | null | undefined;
  meta: DraftMeta;
  isFinal: boolean;
  wide: boolean;
  onList: () => void; // algo cambió en la lista de borradores
  onOpen: (id: string | null) => void;
  askName: (title: string, initial: string, done: (name: string) => void) => void;
  saveCardNote: (card: string, text: string, base: string) => ReturnType<NoteSave>; // la nota de una carta, para todos los planes
};

export function DraftEditor({ trip, city, ctx, member, meta, isFinal, wide, onList, onOpen, askName, saveCardNote }: Props) {
  const id = meta.id;
  const readOnly = !member;
  const [draft, setDraft] = useState<Draft | null>(null); // lo último que confirmó el servidor
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [undoable, setUndoable] = useState(0); // cuántos cambios se pueden deshacer
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Block[] | null>(null);
  const [conflict, setConflict] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null); // en el teléfono: a qué día se está agregando
  const [slot, setSlot] = useState<{ date: string; start: number } | null>(null); // en la agenda: el hueco donde va lo próximo
  const [swapping, setSwapping] = useState<string | null>(null); // el día que se quiere intercambiar con otro
  const [mode, setMode] = useState<"agenda" | "mapa">("agenda");
  const [mapDate, setMapDate] = useState<string | null>(ctx.city.days[0].date); // qué día muestra el mapa (null: todos)
  const [drag, setDrag] = useState<Drag | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const latest = useRef<Block[]>([]);
  const history = useRef<Block[][]>([]);
  const saving = useRef(false);
  const cols = useRef(new Map<string, HTMLDivElement>());
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);

  const load = useCallback((d: Draft) => {
    latest.current = d.blocks;
    setDraft(d);
    setBlocks(d.blocks);
    setLog(d.log);
    history.current = [];
    setUndoable(0);
    setDirty(false);
    setFailed(null);
  }, []);

  useEffect(() => {
    let alive = true;
    getJSON<{ draft: Draft }>(`/api/drafts/${id}`)
      .then((res) => alive && load(res.draft))
      .catch((e) => alive && setLoadError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id, load]);

  // Un cambio: queda en el historial para deshacer, con su renglón en el registro, y se guarda solo.
  const apply: Apply = useCallback(
    (text, fn) => {
      if (readOnly) return;
      const prev = latest.current;
      const next = fn(prev);
      if (next === prev) return;
      latest.current = next;
      history.current = [...history.current.slice(-59), prev];
      setUndoable(history.current.length);
      setBlocks(next);
      setLog((l) => stamp(l, member ?? null, text));
      setDirty(true);
    },
    [member, readOnly],
  );

  const undo = useCallback(() => {
    const prev = history.current.pop();
    if (!prev) return;
    latest.current = prev;
    setUndoable(history.current.length);
    setBlocks(prev);
    setLog((l) => stamp(l, member ?? null, "deshizo el último cambio"));
    setDirty(true);
  }, [member]);

  // Guardado: un rato después del último cambio, con el rev que conocemos. Nunca dos a la vez.
  useEffect(() => {
    if (!dirty || !draft || conflict || readOnly || saving.current || failed === blocks) return;
    const t = setTimeout(async () => {
      saving.current = true;
      setBusy(true);
      try {
        const res = await sendJSON<{ draft: Draft }>(`/api/drafts/${draft.id}`, "PUT", { rev: draft.rev, by: member, blocks, log });
        if (latest.current === blocks) setDirty(false);
        setDraft(res.draft);
        onList();
      } catch (e) {
        const err = e as Error & { status?: number; data?: { draft?: Draft } };
        if (err.status === 409 && err.data?.draft) setConflict(err.data.draft);
        else setFailed(blocks);
      } finally {
        saving.current = false;
        setBusy(false);
      }
    }, 700);
    return () => clearTimeout(t);
  }, [dirty, draft, conflict, readOnly, failed, blocks, log, member, onList]);

  // Si otro lo editó y acá no hay nada sin guardar, se trae su versión sola.
  useEffect(() => {
    if (!draft || meta.rev <= draft.rev || dirty || saving.current) return;
    let alive = true;
    getJSON<{ draft: Draft }>(`/api/drafts/${id}`)
      .then((res) => {
        if (!alive || res.draft.rev <= draft.rev) return;
        load(res.draft);
        setToast(`${res.draft.updatedBy ?? "Alguien"} editó este borrador: ya estás viendo su versión.`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [meta.rev, draft, dirty, id, load]);

  // ---------- arrastrar y estirar ----------

  // Sumar algo en un lugar preciso (el hueco elegido, o donde se soltó).
  const addAt = (b: Block, at: At) => {
    apply(`agregó ${nameOf(ctx, b)} el ${dayShort(ctx, at.date)} a las ${fmt(at.start)}`, (bs) => [...bs, { ...b, ...at }]);
    setSlot(null);
    setSelected(b.id);
  };
  // Intercambiar dos días: pasa todo lo que se puede y cuenta qué se quedó.
  const swap = (a: string, b: string) => {
    const res = swapDays(ctx, latest.current, a, b);
    apply(`intercambió el ${dayShort(ctx, a)} con el ${dayShort(ctx, b)}`, (bs) => swapDays(ctx, bs, a, b).blocks);
    setSwapping(null);
    setSelected(null);
    setSlot(null);
    const stay = res.stay.length ? ` ${res.stay.length === 1 ? "Se quedó donde estaba" : "Se quedaron donde estaban"}: ${res.stay.map((x) => x.name).join(", ")}.` : "";
    const bad = res.bad.length ? ` Quedó en rojo para acomodar: ${res.bad.join(", ")}.` : "";
    setToast(`⇄ Listo: ${dayShort(ctx, a)} y ${dayShort(ctx, b)} intercambiados.${stay}${bad}`);
  };
  // Desde el mapa: suma la carta al día que se está mirando, en el primer hueco donde entra.
  const addCard = (cardId: string, date: string) => {
    const b = newVisit(ctx, cardId, date, 0, viewer);
    const start = fitStart(ctx, latest.current, date, b.minutes);
    apply(`agregó ${nameOf(ctx, b)} el ${dayShort(ctx, date)} a las ${fmt(start)}`, (bs) => [...bs, { ...b, date, start }]);
    setSelected(b.id);
  };
  // Al pasar al mapa se abre en el día de lo que estaba elegido.
  const show = (next: "agenda" | "mapa") => {
    const b = selected ? latest.current.find((x) => x.id === selected) : null;
    if (next === "mapa" && b && mapDate !== null) setMapDate(b.date);
    setSlot(null);
    setMode(next);
  };
  const removeBlock = (b: Block) => {
    setSelected((cur) => (cur === b.id ? null : cur));
    apply(`sacó ${nameOf(ctx, b)}`, (bs) => bs.filter((x) => x.id !== b.id));
  };

  const finish = (d: Drag) => {
    if (!d.moved) {
      // Un toque sin arrastrar: elige el bloque; si es algo del panel, va al hueco elegido.
      if (d.kind !== "new") select(d.id);
      else if (slot) addAt(d.block, slot);
      else setToast("Arrastralo hasta el día y la hora, o tocá primero un hueco de la agenda.");
      return;
    }
    if (d.kind === "new") {
      if (d.at) addAt(d.block, d.at);
      return;
    }
    const current = latest.current.find((b) => b.id === d.id);
    if (!current) return;
    const name = nameOf(ctx, current);
    const change = (text: string) => apply(text, (bs) => withDrag(bs, d, viewer));
    if (d.kind === "move" && d.over) {
      setSelected(null);
      return change(`sacó ${name}`);
    }
    // Lo que se acaba de tocar queda elegido: ahí aparece "Hacer lugar" si se pisa con algo.
    select(d.id);
    if (d.kind === "resize") {
      if (d.start === current.start && d.minutes === (viewer ? (current.options?.[viewer]?.minutes ?? current.minutes) : current.minutes)) return;
      if (viewer) return change(`puso ${minutesLabel(d.minutes)} para ${viewer} en ${name}`);
      return change(d.start !== current.start ? `puso ${name} de ${fmt(d.start)} a ${fmt(d.start + d.minutes)}` : `cambió la duración de ${name} a ${minutesLabel(d.minutes)}`);
    }
    if (!d.at || (d.at.date === current.date && d.at.start === current.start)) return;
    change(d.at.date === current.date ? `movió ${name} a las ${fmt(d.at.start)}` : `movió ${name} al ${dayShort(ctx, d.at.date)} a las ${fmt(d.at.start)}`);
  };

  const begin = (e: ReactPointerEvent, first: Drag) => {
    if (readOnly || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const [from, to] = ctx.axis;
    let cur = first;
    const locate = (x: number, y: number, grab: number): At | null => {
      for (const [date, el] of cols.current) {
        const r = el.getBoundingClientRect();
        if (x < r.left || x >= r.right) continue;
        return { date, start: Math.max(from, Math.min(snap(from + (y - r.top) - grab), to - SNAP)) };
      }
      return null;
    };
    const move = (ev: PointerEvent) => {
      if (!cur.moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      let next: Drag;
      if (cur.kind === "resize") {
        const el = cols.current.get(cur.date);
        if (!el) return;
        const at = Math.max(from, Math.min(to, snap(from + ev.clientY - el.getBoundingClientRect().top)));
        if (cur.top) {
          // Desde arriba cambia a qué hora empieza; el final queda donde estaba.
          const end = first.kind === "resize" ? first.start + first.minutes : at;
          const start = Math.min(at, end - SNAP);
          next = { ...cur, moved: true, start, minutes: end - start };
        } else next = { ...cur, moved: true, minutes: Math.max(SNAP, at - cur.start) };
      } else {
        const p = panel.current?.getBoundingClientRect();
        const over = cur.kind === "move" && !!p && ev.clientX >= p.left && ev.clientX <= p.right && ev.clientY >= p.top && ev.clientY <= p.bottom;
        next = { ...cur, moved: true, over, at: over ? null : locate(ev.clientX, ev.clientY, cur.grab) };
      }
      if (ghost.current) {
        ghost.current.style.left = `${ev.clientX + 12}px`;
        ghost.current.style.top = `${ev.clientY + 10}px`;
      }
      // Cerca del borde de la agenda, se corre sola para llegar a la mañana o a la noche.
      const box = scroller.current?.getBoundingClientRect();
      if (box && ev.clientX >= box.left && ev.clientX <= box.right) {
        if (ev.clientY > box.bottom - 36) scroller.current!.scrollTop += 14;
        else if (ev.clientY < box.top + 70) scroller.current!.scrollTop -= 14;
      }
      const same = JSON.stringify(next) === JSON.stringify(cur);
      cur = next;
      if (!same) setDrag(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDrag(null);
      finish(cur);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const select = (id: string | null) => {
    setSelected(id);
    if (id) setSlot(null);
  };
  const grabBlock = (e: ReactPointerEvent, b: Block, mode: "move" | "resize" | "resize-top") => {
    if (mode !== "move") {
      const minutes = viewer ? (b.options?.[viewer]?.minutes ?? b.minutes) : b.minutes;
      return begin(e, { kind: "resize", top: mode === "resize-top", id: b.id, date: b.date, start: b.start, minutes, moved: false });
    }
    if (readOnly) return select(b.id);
    const top = (e.currentTarget as HTMLElement).getBoundingClientRect().top;
    begin(e, { kind: "move", id: b.id, grab: e.clientY - top, moved: false, at: null, over: false });
  };
  const grabNew = (e: ReactPointerEvent, block: Block, label: string) => begin(e, { kind: "new", block, label, grab: 12, moved: false, at: null, over: false });

  const column = useCallback(
    (date: string) => (el: HTMLDivElement | null) => {
      if (el) cols.current.set(date, el);
      else cols.current.delete(date);
    },
    [],
  );

  // Teclado: deshacer, borrar lo elegido, moverlo de a 15 minutos.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      // Con el diálogo de intercambiar abierto, el teclado solo lo cierra.
      if (swapping) return e.key === "Escape" ? setSwapping(null) : undefined;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return undo();
      }
      if (e.key === "Escape") {
        setSlot(null);
        return setSelected(null);
      }
      const b = selected ? latest.current.find((x) => x.id === selected) : null;
      if (!b || readOnly) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (el?.tagName === "BUTTON") return;
        e.preventDefault();
        setSelected(null);
        apply(`sacó ${nameOf(ctx, b)}`, (bs) => bs.filter((x) => x.id !== b.id));
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const start = Math.max(ctx.axis[0], Math.min(ctx.axis[1] - SNAP, b.start + (e.key === "ArrowUp" ? -SNAP : SNAP)));
        apply(`movió ${nameOf(ctx, b)} a las ${fmt(start)}`, (bs) => patch(bs, b.id, (x) => ({ ...x, start })));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selected, swapping, readOnly, apply, undo, ctx]);

  // ---------- el borrador: nombre, copia, definitivo ----------

  const duplicate = (blocksToCopy: Block[], suggested: string, text: string, then?: () => void) =>
    askName("Nombre de la copia", suggested, async (name) => {
      try {
        const res = await sendJSON<{ draft: Draft }>("/api/drafts", "POST", { city, name, author: member, blocks: blocksToCopy, log: stamp([], member ?? null, text) });
        then?.();
        onList();
        onOpen(res.draft.id);
      } catch (e) {
        setToast((e as Error).message);
      }
    });
  const rename = () =>
    askName("Nombre del borrador", meta.name, async (name) => {
      await sendJSON(`/api/drafts/${id}`, "PUT", { name }).catch((e) => setToast((e as Error).message));
      onList();
    });
  const setFinal = async (final: boolean) => {
    await sendJSON(`/api/drafts/${id}`, "PUT", { final }).catch((e) => setToast((e as Error).message));
    onList();
  };
  const remove = async () => {
    if (!window.confirm(`¿Borrar el borrador «${meta.name}»? No se puede deshacer.`)) return;
    await sendJSON(`/api/drafts/${id}`, "DELETE", {}).catch((e) => setToast((e as Error).message));
    onList();
    onOpen(null);
  };

  const shown = useMemo(() => withDrag(blocks, drag, viewer), [blocks, drag, viewer]);
  // Lo que habría que correr para que lo elegido entre donde está (null si ya entra).
  const fix = useMemo(() => (selected && !readOnly && !selected.startsWith("fix:") ? room(ctx, blocks, selected, viewer) : null), [ctx, blocks, selected, viewer, readOnly]);
  const plan = useMemo(() => toItinerary(ctx, blocks, viewer), [ctx, blocks, viewer]);
  const source = useMemo(() => ({ name: meta.name, final: isFinal }), [meta.name, isFinal]);

  if (loadError) return <p className="mx-4 mt-4 rounded-2xl bg-no/15 px-3 py-2 text-sm text-no">No se pudo abrir el borrador: {loadError}</p>;
  if (!draft) return <p className="mx-4 mt-6 text-sm text-muted">Abriendo el borrador…</p>;

  const block = selected && !selected.startsWith("fix:") ? (blocks.find((b) => b.id === selected) ?? null) : null;
  const fixed = selected?.startsWith("fix:") ? (ctx.agenda.fixed.find((f) => `fix:${f.id}` === selected) ?? null) : null;
  const status = busy ? "Guardando…" : failed ? "No se pudo guardar" : dirty ? "Cambios sin guardar…" : `Guardado · ${draft.updatedBy ?? "alguien"} ${ago(draft.updatedAt)}`;
  const detail = block ? (
    <Inspector key={block.id} ctx={ctx} members={trip.members} blocks={blocks} block={block} viewer={viewer} readOnly={readOnly} apply={apply} saveCardNote={saveCardNote} onClose={() => setSelected(null)} />
  ) : fixed ? (
    <FixedInfo fixed={fixed} onClose={() => setSelected(null)} />
  ) : null;
  const pill = "rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold disabled:opacity-40";
  const mapProps = { ctx, blocks, viewer, date: mapDate, selected, readOnly, onDate: setMapDate, onSelect: select, onAdd: addCard };

  return (
    <section className="mt-3 px-4">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-2xl font-extrabold">
          {isFinal ? "★ " : ""}
          {meta.name}
        </h2>
        <span className="text-sm text-muted">
          {meta.author ? `de ${meta.author} · ` : ""}
          {status}
        </span>
        {failed && (
          <button type="button" className="text-sm font-semibold text-sky-300" onClick={() => setFailed(null)}>
            Reintentar
          </button>
        )}
        <span className="flex-1" />
        {/* En computadora el PDF va acá arriba, a la vista (sale de lo que se está mirando: el grupo o una persona). */}
        {wide && <DownloadAll compact plan={plan} trip={trip} city={city} draft={source} />}
        {!readOnly && (
          <>
            <button type="button" className={pill} disabled={!undoable} onClick={undo} title="Ctrl/Cmd + Z">
              ↩ Deshacer
            </button>
            <button type="button" className={cx(pill, isFinal && "!bg-must/20 text-must")} onClick={() => setFinal(!isFinal)}>
              {isFinal ? "★ Es el definitivo" : "☆ Marcar definitivo"}
            </button>
            <button type="button" className={pill} onClick={() => duplicate(blocks, `${meta.name} (copia)`, `duplicó «${meta.name}»`)}>
              ⧉ Duplicar
            </button>
            <button type="button" className={pill} onClick={rename}>
              ✎ Renombrar
            </button>
            <button type="button" className={pill} onClick={remove}>
              🗑 Borrar
            </button>
          </>
        )}
      </div>

      <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto">
        <div className="flex shrink-0 rounded-full bg-white/10 p-0.5">
          {(["agenda", "mapa"] as const).map((m) => (
            <button key={m} type="button" onClick={() => show(m)} className={cx("rounded-full px-3 py-1 text-sm font-semibold", mode === m ? "bg-white text-black" : "text-white")}>
              {m === "mapa" ? "🗺️ Mapa" : wide ? "📅 Agenda" : "☰ Lista"}
            </button>
          ))}
        </div>
        <span className="shrink-0 pl-1 text-sm text-muted">Ver el plan de</span>
        {[null, ...ctx.members].map((m) => (
          <button
            key={m ?? "grupo"}
            type="button"
            onClick={() => setViewer(m)}
            className={cx("flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold", viewer === m ? "bg-white text-black" : "bg-white/10")}
          >
            {m ? (
              <>
                <Avatar name={m} members={trip.members} size="sm" className="!h-5 !w-5 !text-[10px]" /> {m}
              </>
            ) : (
              "👥 El grupo"
            )}
          </button>
        ))}
      </div>

      {wide ? (
        <div className="mt-3 flex items-start gap-3">
          {mode === "mapa" && <DayMap {...mapProps} className="h-[calc(100dvh-13.5rem)] min-h-[420px] min-w-0 flex-1" />}
          <div ref={scroller} className={cx("h-[calc(100dvh-13.5rem)] min-h-[420px] min-w-0 flex-1 overflow-auto rounded-3xl border border-line bg-surface", mode === "mapa" && "hidden")}>
            <Agenda
              ctx={ctx}
              members={trip.members}
              blocks={shown}
              viewer={viewer}
              readOnly={readOnly}
              selected={selected}
              dragging={drag?.moved ? (drag.kind === "new" ? drag.block.id : drag.id) : null}
              onSelect={select}
              onGrab={grabBlock}
              onRemove={removeBlock}
              slot={slot}
              onSlot={setSlot}
              onQuick={(k) => slot && addAt(k === "almuerzo" ? newLunch(slot.date, slot.start) : newOwn(slot.date, slot.start), slot)}
              onSwap={setSwapping}
              column={column}
            />
            {/* Si lo elegido se pisa con lo que tiene alrededor: un clic y entra. */}
            {block && fix && !drag && (
              <div className="pointer-events-none sticky bottom-3 z-30 flex justify-center px-3">
                <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-2xl border border-accent bg-surface-2 py-1.5 pl-3 pr-1.5 text-sm shadow-2xl">
                  <span className="min-w-0 truncate">
                    <b>{blockTitle(ctx, block)}</b> se pisa con lo que tiene alrededor
                  </span>
                  <button
                    type="button"
                    title={`${roomLabel(fix)}. Lo que tiene hora fija no se toca.`}
                    onClick={() => apply(`hizo lugar para ${nameOf(ctx, block)}`, (bs) => room(ctx, bs, block.id, viewer)?.blocks ?? bs)}
                    className="shrink-0 rounded-xl bg-accent px-3 py-1.5 font-bold"
                  >
                    ↕ Hacer lugar
                  </button>
                </div>
              </div>
            )}
          </div>
          <aside
            ref={panel}
            className={cx("no-scrollbar h-[calc(100dvh-13.5rem)] min-h-[420px] w-[330px] shrink-0 space-y-3 overflow-y-auto rounded-3xl", drag?.kind === "move" && drag.over && "outline-2 outline-dashed outline-no")}
          >
            {drag?.kind === "move" && drag.moved && (
              <div className={cx("rounded-3xl border border-dashed p-4 text-center text-sm font-semibold", drag.over ? "border-no bg-no/15 text-[#ff8fa3]" : "border-line text-muted")}>🗑 Soltá acá para sacarlo del plan</div>
            )}
            {detail}
            {mode === "mapa" && <StopList ctx={ctx} blocks={blocks} viewer={viewer} date={mapDate} selected={selected} onSelect={select} />}
            {!readOnly && mode === "agenda" && (
              <AddPanel
                ctx={ctx}
                blocks={blocks}
                viewer={viewer}
                date={ctx.city.days[0].date}
                onGrab={grabNew}
                hint={slot ? `Tocá algo y va el ${dayShort(ctx, slot.date)} a las ${fmt(slot.start)}. Esc para cancelar.` : undefined}
              />
            )}
            <LogPanel log={log} members={trip.members} />
          </aside>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {mode === "mapa" ? (
            <>
              <DayMap {...mapProps} className="h-[56dvh] min-h-[320px]" />
              <StopList ctx={ctx} blocks={blocks} viewer={viewer} date={mapDate} selected={selected} onSelect={setSelected} />
            </>
          ) : (
            <DraftList ctx={ctx} members={trip.members} blocks={blocks} viewer={viewer} readOnly={readOnly} onSelect={setSelected} onAdd={setAdding} onSwap={setSwapping} />
          )}
          <DownloadAll plan={plan} trip={trip} city={city} draft={source} />
          {plan.days.map((d) => (
            <details key={d.day.date} className="overflow-hidden rounded-3xl border border-line bg-surface">
              <summary className="cursor-pointer p-4 text-sm font-semibold">🖼️ Imagen del {dateLabel(d.day.date, d.day.weekday).toLowerCase()}</summary>
              <DayImage
                day={d}
                title={dateLabel(d.day.date, d.day.weekday)}
                subtitle={`${ctx.city.name} · ${KIND[d.day.kind] ?? d.day.kind}`}
                base={{ lat: ctx.city.base.lat, lng: ctx.city.base.lng, label: ctx.city.base.address }}
                person={viewer}
                tripName={trip.name}
              />
            </details>
          ))}
          <LogPanel log={log} members={trip.members} />
          {(detail || adding) && (
            <div className="fixed inset-0 z-50 flex items-end bg-black/60" onClick={() => (setSelected(null), setAdding(null))}>
              <div className="max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl" onClick={(e) => e.stopPropagation()}>
                {detail ?? (
                  <AddPanel
                    ctx={ctx}
                    blocks={blocks}
                    viewer={viewer}
                    date={adding!}
                    onPick={(b) => {
                      const start = fitStart(ctx, latest.current, adding!, b.minutes);
                      apply(`agregó ${nameOf(ctx, b)} el ${dayShort(ctx, adding!)} a las ${fmt(start)}`, (bs) => [...bs, { ...b, date: adding!, start }]);
                      setAdding(null);
                      setSelected(b.id);
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lo que se arrastra desde el panel, mientras no está sobre un día. */}
      <div
        ref={ghost}
        className="pointer-events-none fixed z-[70] rounded-xl border border-accent bg-surface-2 px-2.5 py-1.5 text-xs font-semibold shadow-2xl"
        style={{ display: drag?.kind === "new" && drag.moved && !drag.at ? "block" : "none" }}
      >
        {drag?.kind === "new" ? drag.label : ""}
      </div>

      {swapping && !readOnly && <SwapDialog ctx={ctx} blocks={blocks} date={swapping} onPick={(other) => swap(swapping, other)} onClose={() => setSwapping(null)} />}

      {conflict && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-5">
            <h3 className="font-display text-xl font-extrabold">⚠️ {conflict.updatedBy ?? "Alguien"} también lo editó</h3>
            <p className="mt-2 text-sm text-muted">
              Mientras hacías cambios, {conflict.updatedBy ?? "otra persona"} guardó los suyos en «{meta.name}» ({ago(conflict.updatedAt)}). No se pisó nada: elegí qué hacer con lo tuyo.
            </p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                className="w-full rounded-2xl bg-accent py-3 font-bold"
                onClick={() => {
                  const theirs = conflict;
                  duplicate(blocks, `${meta.name} (${member ?? "copia"})`, `guardó su versión de «${meta.name}» como copia`, () => {
                    load(theirs);
                    setConflict(null);
                  });
                }}
              >
                Guardar lo mío como copia
              </button>
              <button
                type="button"
                className="w-full rounded-2xl bg-white/10 py-3 font-semibold"
                onClick={() => {
                  load(conflict);
                  setConflict(null);
                }}
              >
                Descartar lo mío y ver lo de {conflict.updatedBy ?? "la otra persona"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
