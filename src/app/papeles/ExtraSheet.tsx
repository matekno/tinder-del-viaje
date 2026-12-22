"use client";

// La hoja para agregar algo que el viaje no pide: qué es, de qué lugar, para quiénes y el link de Drive. La carpeta donde
// se sube sale de lo que se eligió, así nadie tiene que saber cómo está ordenado el Drive.
import { useState } from "react";
import { EXTRAS, PLACE_FOLDER, TITLE_MAX, extraFolder, placeName, type ExtraKind, type Papeles } from "@/lib/papeles";
import { cx } from "@/lib/ui";
import { Ext } from "./parts";
import { Footer, LinkField, SheetFrame, Step, WhoPicker, linkError } from "./sheetParts";

export type NewExtra = { kind: ExtraKind; title: string; place: string | null; who: string[]; url: string };

type FormProps = {
  target: string | null; // la persona que se está mirando; null en la vista de todos
  me: string;
  members: string[];
  papeles: Papeles;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (p: NewExtra) => void;
};

export function ExtraSheet({ open, ...form }: FormProps & { open: boolean }) {
  return (
    <SheetFrame open={open} label="Agregar otra cosa" onClose={form.onClose}>
      {open && (
        <>
          <h2 className="font-display text-2xl font-extrabold leading-tight">Agregar otra cosa</h2>
          <p className="mt-0.5 text-sm text-muted">Una reserva, una entrada, un documento: lo que no esté en la lista.</p>
          <ExtraForm {...form} />
        </>
      )}
    </SheetFrame>
  );
}

const pill = (on: boolean) => cx("rounded-full px-3 py-1.5 text-sm font-semibold", on ? "bg-white text-black" : "bg-white/10");

function ExtraForm({ target, me, members, papeles, busy, error, onClose, onSave }: FormProps) {
  const [kind, setKind] = useState<ExtraKind>("reserva");
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState<string | null>(null);
  const [who, setWho] = useState([target ?? me]);
  const [url, setUrl] = useState("");
  const [tried, setTried] = useState(false);
  const nameless = title.trim().length < 2;
  const folder = extraFolder(papeles, place, who);
  const example = EXTRAS.find((x) => x.id === kind)!.example;
  // Con algo pegado ya se puede tocar Agregar: si falta el nombre o el link no sirve, ahí se ve por qué.
  const ready = who.length > 0 && !!url.trim() && !busy;

  return (
    <form
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (ready && !nameless && !linkError(url)) onSave({ kind, title: title.trim(), place, who, url: url.trim() });
      }}
    >
      <ol className="space-y-5">
        <Step n={1} title="Qué es">
          <div className="flex flex-wrap gap-2">
            {EXTRAS.map((x) => (
              <button key={x.id} type="button" aria-pressed={kind === x.id} onClick={() => setKind(x.id)} className={pill(kind === x.id)}>
                {x.icon} {x.label}
              </button>
            ))}
          </div>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={TITLE_MAX}
            placeholder={`Nombre. Ej.: ${example}`}
            aria-label="Nombre"
            className="mt-2 w-full rounded-2xl border border-line bg-surface-2 px-3 py-3 text-base outline-none placeholder:text-muted/60 focus:border-white/40"
          />
        </Step>

        <Step n={2} title="De qué lugar es" optional>
          <div className="flex flex-wrap gap-2">
            {Object.keys(PLACE_FOLDER).map((p) => (
              <button key={p} type="button" aria-pressed={place === p} onClick={() => setPlace(place === p ? null : p)} className={pill(place === p)}>
                {placeName(p)}
              </button>
            ))}
          </div>
        </Step>

        <Step n={3} title="Para quiénes">
          <WhoPicker it={{ who: members, skipped: {} }} value={who} onChange={setWho} base={target ?? me} me={me} members={members} everyone />
        </Step>

        <Step n={4} title="Subilo a Drive y pegá el link">
          <p className="text-sm text-muted">
            Va en la carpeta <b className="text-white">{folder.name || "del viaje"}</b>. La app no guarda archivos: solo el link.
          </p>
          <div className="mb-3 mt-2">
            <Ext href={folder.url} tone="upload">
              Subir a {folder.name || "la carpeta"}
            </Ext>
          </div>
          <LinkField value={url} onChange={setUrl} show={tried} />
        </Step>
      </ol>

      <Footer busy={busy} error={tried && nameless ? "Falta el nombre, arriba de todo: así los demás saben qué es." : error} ready={ready} onClose={onClose} label="Agregar" />
    </form>
  );
}
