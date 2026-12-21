"use client";

// La hoja que sube desde abajo para resolver un papel ahí mismo: "Ya lo subí" (se pega el link del archivo que ya está
// en Drive) o "No hace falta" (con el motivo). El archivo se sube a Drive; acá solo va el link.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { parseDriveLink } from "@/lib/drive";
import { LABEL_MAX, WHY_MAX, folderOf, labelsFor, missing, type Item, type Papeles } from "@/lib/papeles";
import { cx, joinEs } from "@/lib/ui";
import type { Mode } from "./context";
import { Ext } from "./parts";

type Props = {
  it: Item | null;
  target: string | null;
  mode: Mode;
  me: string;
  members: string[];
  papeles: Papeles;
  busy: boolean;
  error: string | null;
  onMode: (mode: Mode) => void;
  onClose: () => void;
  onLink: (p: { url: string; label: string; who: string[] }) => void;
  onSkip: (p: { who: string[]; why: string }) => void;
};

export function PaperSheet(props: Props) {
  const { it, target, mode, onClose } = props;
  const open = !!it;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {it && (
        <motion.div className="fixed inset-0 z-50 flex items-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <button className="absolute inset-0 bg-black/60" onClick={onClose} aria-label="Cerrar" />
          <motion.div
            role="dialog"
            aria-modal
            aria-label={`${it.title}: ${mode === "link" ? "ya lo subí" : "no hace falta"}`}
            className="relative mx-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-t border-line bg-surface p-5 pb-8"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
          >
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-white/20" />
            <div className="grid grid-cols-2 gap-1 rounded-full bg-white/5 p-1 text-sm font-semibold">
              {(["link", "skip"] as const).map((m) => (
                <button key={m} type="button" onClick={() => props.onMode(m)} className={cx("rounded-full py-2", mode === m ? "bg-white text-black" : "text-muted")}>
                  {m === "link" ? "Ya lo subí" : "No hace falta"}
                </button>
              ))}
            </div>
            <h2 className="mt-4 font-display text-2xl font-extrabold leading-tight">
              {it.icon} {it.title}
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              {target && it.kind === "doc" ? `De ${target}. ` : ""}
              {it.detail}
            </p>
            {/* Cada modo con su estado: al cambiar de papel o de modo, arranca de cero. */}
            {mode === "link" ? <LinkForm key={`${it.key}-${target}`} {...props} it={it} /> : <SkipForm key={`${it.key}-${target}`} {...props} it={it} />}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type FormProps = Props & { it: Item };

// A quiénes se les marca por defecto: la persona de la fila, o quien marca si le toca; si no, a los que les falta.
function defaultWho(it: Item, target: string | null, me: string) {
  if (target && it.who.includes(target)) return [target];
  const lack = missing(it);
  if (lack.includes(me)) return [me];
  if (lack.length) return lack;
  return it.who.includes(me) ? [me] : it.who;
}

function LinkForm({ it, target, me, members, papeles, busy, error, onClose, onLink }: FormProps) {
  const [url, setUrl] = useState("");
  const [touched, setTouched] = useState(false);
  const [label, setLabel] = useState(labelsFor(it)[0]);
  const [who, setWho] = useState(() => defaultWho(it, target, me));
  const parsed = url.trim() ? parseDriveLink(url) : null;
  const bad = parsed && "error" in parsed ? parsed.error : null;
  const folder = folderOf(papeles, it, it.kind === "doc" ? (target ?? who[0] ?? null) : null);
  const canPaste = typeof navigator !== "undefined" && !!navigator.clipboard?.readText;
  // Con algo pegado ya se puede tocar Guardar: si el link no sirve, ahí se ve por qué.
  const ready = !!url.trim() && who.length > 0 && !busy;

  const paste = () =>
    navigator.clipboard.readText().then(
      (text) => {
        setUrl(text);
        setTouched(true);
      },
      () => document.getElementById("paper-link")?.focus(),
    );

  return (
    <form
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (ready && !bad) onLink({ url: url.trim(), label: label.trim(), who });
      }}
    >
      <ol className="space-y-5">
        <Step n={1} title="Subilo a Drive">
          <p className="text-sm text-muted">
            A la carpeta <b className="text-white">{folder.name || "del viaje"}</b>. La app no guarda archivos: solo el link.
          </p>
          <div className="mt-2">
            <Ext href={folder.url} tone="upload">
              Subir a {folder.name || "la carpeta"}
            </Ext>
          </div>
        </Step>

        <Step n={2} title="Pegá el link">
          <p className="text-sm text-muted">En Drive, en el archivo: Compartir → Copiar vínculo.</p>
          <div className="mt-2 flex gap-2">
            <input
              id="paper-link"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onPaste={() => setTouched(true)}
              onBlur={() => setTouched(true)}
              placeholder="https://drive.google.com/file/d/…"
              className="min-w-0 flex-1 rounded-2xl border border-line bg-surface-2 px-3 py-3 text-base outline-none placeholder:text-muted/60 focus:border-white/40"
            />
            {canPaste && (
              <button type="button" onClick={paste} className="shrink-0 rounded-2xl bg-white/10 px-3 text-sm font-semibold">
                Pegar
              </button>
            )}
          </div>
          {bad && touched && <p className="mt-1.5 text-sm text-no">{bad}</p>}
          {parsed && !bad && <p className="mt-1.5 text-sm text-si">✓ Es un archivo de Drive.</p>}
        </Step>

        <Step n={3} title="Qué es" optional>
          <div className="flex flex-wrap gap-2">
            {labelsFor(it).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLabel(l)}
                className={cx("rounded-full px-3 py-1.5 text-sm font-semibold", label === l ? "bg-white text-black" : "bg-white/10")}
              >
                {l}
              </button>
            ))}
          </div>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={LABEL_MAX}
            placeholder="Otra cosa: Reserva, Captura…"
            aria-label="Etiqueta"
            className="mt-2 w-full rounded-2xl border border-line bg-surface-2 px-3 py-2.5 text-base outline-none placeholder:text-muted/60 focus:border-white/40"
          />
        </Step>

        {it.kind !== "doc" && it.who.length > 1 && (
          <Step n={4} title="A quiénes cubre">
            <WhoPicker it={it} value={who} onChange={setWho} base={target ?? me} me={me} members={members} />
          </Step>
        )}
      </ol>

      <Footer busy={busy} error={error} ready={ready} onClose={onClose} label="Guardar el link" />
    </form>
  );
}

function SkipForm({ it, target, me, members, busy, error, onClose, onSkip }: FormProps) {
  const [why, setWhy] = useState("");
  const [who, setWho] = useState(() => defaultWho(it, target, me));
  const ready = why.trim().length >= 3 && who.length > 0 && !busy;
  return (
    <form
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSkip({ who, why: why.trim() });
      }}
    >
      <p className="text-sm text-muted">
        Para cuando el viaje dice que hace falta pero no: por ejemplo, si alguien duerme en lo de un familiar. Deja de contar como
        que falta, y todos ven el motivo.
      </p>
      <label className="mt-4 block text-sm font-semibold" htmlFor="paper-why">
        Por qué no hace falta
      </label>
      <input
        id="paper-why"
        value={why}
        onChange={(e) => setWhy(e.target.value)}
        maxLength={WHY_MAX}
        placeholder="Duerme en lo de su hermana"
        className="mt-1.5 w-full rounded-2xl border border-line bg-surface-2 px-3 py-3 text-base outline-none placeholder:text-muted/60 focus:border-white/40"
      />
      {it.who.length > 1 && (
        <div className="mt-4">
          <div className="text-sm font-semibold">Para quién</div>
          <div className="mt-1.5">
            <WhoPicker it={it} value={who} onChange={setWho} base={target ?? me} me={me} members={members} skip />
          </div>
        </div>
      )}
      <Footer busy={busy} error={error} ready={ready} onClose={onClose} label="Guardar" />
    </form>
  );
}

function Step({ n, title, optional, children }: { n: number; title: string; optional?: boolean; children: React.ReactNode }) {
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

function Footer({ busy, error, ready, onClose, label }: { busy: boolean; error: string | null; ready: boolean; onClose: () => void; label: string }) {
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

// Solo yo (o la persona de la fila) · Todos los que lo necesitan · Elegir personas.
function WhoPicker({ it, value, onChange, base, me, members, skip }: { it: Item; value: string[]; onChange: (v: string[]) => void; base: string; me: string; members: string[]; skip?: boolean }) {
  const need = it.who.filter((m) => !it.skipped[m]);
  const same = (a: string[]) => a.length === value.length && a.every((m) => value.includes(m));
  const solo = it.who.includes(base);
  const all = skip ? it.who : need;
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
            {skip ? "Todos" : "Todos los que lo necesitan"} ({all.length})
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
