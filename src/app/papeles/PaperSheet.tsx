"use client";

// La hoja que sube desde abajo para resolver un papel ahí mismo: "Ya lo subí" (se pega el link del archivo que ya está
// en Drive) o "No hace falta" (con el motivo). El archivo se sube a Drive; acá solo va el link.
import { useState } from "react";
import { LABEL_MAX, WHY_MAX, folderOf, labelsFor, missing, type Item, type Papeles } from "@/lib/papeles";
import { cx } from "@/lib/ui";
import type { Mode } from "./context";
import { Ext } from "./parts";
import { Footer, LinkField, SheetFrame, Step, WhoPicker, linkError } from "./sheetParts";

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
  return (
    <SheetFrame open={!!it} label={it ? `${it.title}: ${mode === "link" ? "ya lo subí" : "no hace falta"}` : ""} onClose={onClose}>
      {it && (
        <>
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
        </>
      )}
    </SheetFrame>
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
  const [tried, setTried] = useState(false);
  const [label, setLabel] = useState(labelsFor(it)[0]);
  const [who, setWho] = useState(() => defaultWho(it, target, me));
  const bad = linkError(url);
  const folder = folderOf(papeles, it, it.kind === "doc" ? (target ?? who[0] ?? null) : null);
  // Con algo pegado ya se puede tocar Guardar: si el link no sirve, ahí se ve por qué.
  const ready = !!url.trim() && who.length > 0 && !busy;

  return (
    <form
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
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
          <LinkField value={url} onChange={setUrl} show={tried} />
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
            <WhoPicker it={it} value={who} onChange={setWho} base={target ?? me} me={me} members={members} everyone />
          </div>
        </div>
      )}
      <Footer busy={busy} error={error} ready={ready} onClose={onClose} label="Guardar" />
    </form>
  );
}
