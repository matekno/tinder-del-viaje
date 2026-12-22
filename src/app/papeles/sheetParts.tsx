"use client";

// Lo que comparten las hojas de Papeles (PaperSheet y ExtraSheet): el marco que sube desde abajo, los pasos, el campo para
// pegar el link de Drive y a quiénes cubre.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { parseDriveLink } from "@/lib/drive";
import type { Item } from "@/lib/papeles";
import { cx, joinEs } from "@/lib/ui";

export function SheetFrame({ open, label, onClose, children }: { open: boolean; label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <button className="absolute inset-0 bg-black/60" onClick={onClose} aria-label="Cerrar" />
          <motion.div
            role="dialog"
            aria-modal
            aria-label={label}
            className="relative mx-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-t border-line bg-surface p-5 pb-8"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
          >
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-white/20" />
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Por qué no sirve lo que se pegó; null si está vacío o es un archivo de Drive.
export function linkError(url: string) {
  const parsed = url.trim() ? parseDriveLink(url) : null;
  return parsed && "error" in parsed ? parsed.error : null;
}

// show: ya se intentó guardar, así que el error se muestra aunque el campo siga enfocado.
export function LinkField({ value, onChange, show }: { value: string; onChange: (v: string) => void; show: boolean }) {
  const [touched, setTouched] = useState(false);
  const bad = linkError(value);
  const canPaste = typeof navigator !== "undefined" && !!navigator.clipboard?.readText;
  const paste = () =>
    navigator.clipboard.readText().then(
      (text) => {
        onChange(text);
        setTouched(true);
      },
      () => document.getElementById("paper-link")?.focus(),
    );
  return (
    <>
      <p className="text-sm text-muted">En Drive, en el archivo: Compartir → Copiar vínculo.</p>
      <div className="mt-2 flex gap-2">
        <input
          id="paper-link"
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={() => setTouched(true)}
          onBlur={() => setTouched(true)}
          placeholder="https://drive.google.com/file/d/…"
          aria-label="Link de Drive"
          className="min-w-0 flex-1 rounded-2xl border border-line bg-surface-2 px-3 py-3 text-base outline-none placeholder:text-muted/60 focus:border-white/40"
        />
        {canPaste && (
          <button type="button" onClick={paste} className="shrink-0 rounded-2xl bg-white/10 px-3 text-sm font-semibold">
            Pegar
          </button>
        )}
      </div>
      {bad && (touched || show) && <p className="mt-1.5 text-sm text-no">{bad}</p>}
      {value.trim() && !bad && <p className="mt-1.5 text-sm text-si">✓ Es un archivo de Drive.</p>}
    </>
  );
}

export function Step({ n, title, optional, children }: { n: number; title: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-black">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {title}
          {optional && <span className="font-normal text-muted"> (opcional)</span>}
        </div>
        <div className="mt-1">{children}</div>
      </div>
    </li>
  );
}

export function Footer({ busy, error, ready, onClose, label }: { busy: boolean; error: string | null; ready: boolean; onClose: () => void; label: string }) {
  return (
    <>
      {error && <p className="mt-4 rounded-2xl bg-no/15 px-3 py-2 text-sm font-semibold text-no">{error}</p>}
      <div className="mt-5 flex items-center justify-between gap-3">
        <button type="button" onClick={onClose} className="px-2 py-3 text-muted">
          Cancelar
        </button>
        <button type="submit" disabled={!ready} className="rounded-full bg-white px-5 py-3 font-bold text-black disabled:opacity-40">
          {busy ? "Guardando…" : label}
        </button>
      </div>
    </>
  );
}

// Solo yo (o la persona de la fila) · Todos los que lo necesitan · Elegir personas. everyone: "Todos" son todos, también los
// que marcaron que no les hace falta.
export function WhoPicker({ it, value, onChange, base, me, members, everyone }: { it: Pick<Item, "who" | "skipped">; value: string[]; onChange: (v: string[]) => void; base: string; me: string; members: string[]; everyone?: boolean }) {
  const need = it.who.filter((m) => !it.skipped[m]);
  const same = (a: string[]) => a.length === value.length && a.every((m) => value.includes(m));
  const solo = it.who.includes(base);
  const all = everyone ? it.who : need;
  const [picking, setPicking] = useState(() => !(solo && same([base])) && !same(all));
  const pill = (on: boolean) => cx("rounded-full px-3 py-1.5 text-sm font-semibold", on ? "bg-white text-black" : "bg-white/10");
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {solo && (
          <button type="button" className={pill(!picking && same([base]))} onClick={() => {
              setPicking(false);
              onChange([base]);
            }}
          >
            Solo {base === me ? "yo" : base}
          </button>
        )}
        {all.length > 1 && (
          <button type="button" className={pill(!picking && same(all))} onClick={() => {
              setPicking(false);
              onChange(all);
            }}
          >
            {everyone ? "Todos" : "Todos los que lo necesitan"} ({all.length})
          </button>
        )}
        <button type="button" className={pill(picking)} onClick={() => setPicking(true)}>
          Elegir
        </button>
      </div>
      {picking && (
        <div className="mt-3 flex flex-wrap gap-2">
          {it.who.map((m) => {
            const on = value.includes(m);
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? value.filter((x) => x !== m) : it.who.filter((x) => x === m || value.includes(x)))}
                className={cx("flex h-9 items-center gap-2 rounded-full pl-1 pr-3 text-sm font-semibold", on ? "bg-white text-black" : "bg-white/10")}
              >
                <Avatar name={m} members={members} size="sm" /> {m}
              </button>
            );
          })}
        </div>
      )}
      {!picking && value.length > 0 && !same([base]) && <p className="mt-2 text-xs text-muted">{joinEs(value)}</p>}
    </div>
  );
}
