"use client";

// Las notas en pantalla: el campo para escribirlas (en el detalle de un bloque) y cómo se leen en la lista y en la recomendación.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { NOTE_ICON, type CardNote, type PlanNote } from "@/lib/notes";
import { cx } from "@/lib/ui";

// Lo que pasó al guardar: listo, alguien la cambió en el medio (y cómo quedó), o no se pudo.
export type NoteResult = { ok: true } | { clash: CardNote | null } | { error: string };
export type NoteSave = (text: string, base: string) => NoteResult | Promise<NoteResult>;

type Props = {
  icon: string;
  title: string;
  hint?: string;
  add: string; // el botón para empezar una nota, cuando no hay
  value: string; // lo guardado
  meta?: string; // quién la escribió y cuándo
  placeholder: string;
  max: number;
  readOnly: boolean;
  save: NoteSave;
};

// Se guarda al salir del campo (o con Ctrl/Cmd + Enter). Mientras se escribe no se pisa con lo que llega del servidor;
// si otro la cambió en el medio, no se pierde nada: se muestra lo de cada uno y se elige.
export function NoteField({ icon, title, hint, add, value, meta, placeholder, max, readOnly, save }: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ mine: string; theirs?: CardNote | null; error?: string } | null>(null);
  const base = useRef(value);
  const pending = useRef<string | null>(null); // lo escrito que todavía no se guardó
  const cancel = useRef(false);
  const saver = useRef(save);
  useEffect(() => {
    saver.current = save;
  });

  const commit = async (next: string, from: string) => {
    pending.current = null;
    if (next.trim() === from.trim()) return setProblem(null);
    setBusy(true);
    const res = await saver.current(next, from);
    setBusy(false);
    if ("clash" in res) setProblem({ mine: next, theirs: res.clash });
    else if ("error" in res) setProblem({ mine: next, error: res.error });
    else setProblem(null);
  };

  // Si el campo desaparece sin perder el foco (se eligió otro bloque, se cerró el panel), igual se guarda.
  useEffect(
    () => () => {
      if (pending.current !== null) void saver.current(pending.current, base.current);
    },
    [],
  );

  if (readOnly)
    return value ? (
      <div className="w-full">
        <div className="text-xs font-semibold text-muted">
          {icon} {title}
        </div>
        <p className="mt-0.5 whitespace-pre-line text-sm text-sky-100">{value}</p>
        {meta && <div className="mt-0.5 text-[11px] text-muted">{meta}</div>}
      </div>
    ) : null;

  if (!value && !open && !editing && !problem)
    return (
      <button
        type="button"
        // Sin robarle el foco al campo que se está escribiendo: si ese se achica al perderlo, el clic caería en otro lado.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(true)}
        className="order-last rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold hover:bg-white/15"
      >
        ＋ {icon} {add}
      </button>
    );

  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      cancel.current = true;
      e.currentTarget.blur();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.blur();
  };

  return (
    <div className="w-full">
      <label className="block">
        <span className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
          <b>
            {icon} {title}
          </b>
          {hint && <span className="text-muted">{hint}</span>}
        </span>
        <textarea
          value={editing ? text : value}
          autoFocus={open && !value}
          maxLength={max}
          rows={2}
          placeholder={placeholder}
          onFocus={() => {
            base.current = value;
            setText(value);
            setEditing(true);
          }}
          onChange={(e) => {
            setText(e.target.value);
            pending.current = e.target.value;
          }}
          onKeyDown={key}
          // Al salir no cambia de tamaño nada (ni se cierra si quedó vacío): si no, el clic que lo hizo salir caería en otro lado.
          onBlur={() => {
            setEditing(false);
            if (cancel.current) {
              cancel.current = false;
              pending.current = null;
              return;
            }
            void commit(text, base.current);
          }}
          className="mt-1 block max-h-48 min-h-[3.25rem] w-full resize-none rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none [field-sizing:content] focus:border-white/40"
        />
      </label>
      <div className="mt-0.5 flex min-h-4 gap-2 text-[11px] leading-4 text-muted">
        <span className="min-w-0 flex-1 truncate">{busy ? "Guardando…" : editing ? "Se guarda al salir del campo · Esc para no cambiar nada" : meta}</span>
        {editing && text.length > max * 0.8 && <span className="shrink-0 tabular-nums">{max - text.length}</span>}
      </div>
      {problem && (
        <div className={cx("mt-1.5 rounded-xl px-2.5 py-2 text-xs", problem.error ? "bg-no/15 text-[#ff8fa3]" : "bg-must/15 text-must")}>
          {problem.error ? (
            <b>No se pudo guardar: {problem.error}</b>
          ) : (
            <b>
              Mientras escribías, {problem.theirs?.by ?? "alguien"} la {problem.theirs ? "cambió" : "borró"}. Quedó lo {problem.theirs?.by ? `de ${problem.theirs.by}` : "suyo"}; lo tuyo era:
            </b>
          )}
          <p className="mt-1 whitespace-pre-line rounded-lg bg-black/25 px-2 py-1 text-white/90">{problem.mine || "(vacía)"}</p>
          <div className="mt-1.5 flex gap-2">
            <button type="button" onClick={() => void commit(problem.mine, problem.error ? base.current : (problem.theirs?.text ?? ""))} className="rounded-full bg-white/15 px-2.5 py-1 font-semibold text-white">
              {problem.error ? "Reintentar" : "Poner lo mío"}
            </button>
            <button type="button" onClick={() => setProblem(null)} className="rounded-full px-2.5 py-1 font-semibold text-white/80">
              {problem.error ? "Descartar" : "Dejar la suya"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Las notas tal como se leen en la lista del día y en la recomendación.
export function NoteLines({ notes, className }: { notes?: PlanNote[]; className?: string }) {
  if (!notes?.length) return null;
  return (
    <>
      {notes.map((n) => (
        <span key={n.scope} className={cx("mt-1 block whitespace-pre-line text-xs text-sky-200", className)} title={n.scope === "lugar" ? "Nota para todos los planes" : "Nota de este borrador"}>
          {NOTE_ICON[n.scope]} {n.text}
        </span>
      ))}
    </>
  );
}
