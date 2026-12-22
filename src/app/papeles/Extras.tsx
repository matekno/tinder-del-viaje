"use client";

// Lo que alguien agregó y el viaje no pide: una reserva, una entrada, otro documento. No suma a los totales ni a lo que
// falta: está o no está. Se carga con ExtraSheet y se borra con la ✕, como cualquier link pegado desde la app.
import { extraOf, extraPlace, people, type PaperFile } from "@/lib/papeles";
import { joinEs } from "@/lib/ui";
import { usePaperActions } from "./context";
import { FileLink } from "./parts";

export function AddExtra({ member }: { member: string | null }) {
  const actions = usePaperActions();
  if (!actions) return null;
  return (
    <button type="button" onClick={() => actions.add(member)} className="mt-2 w-full rounded-2xl border border-dashed border-white/30 px-4 py-3 text-center">
      <span className="block font-semibold">＋ Agregar otra cosa</span>
      <span className="block text-xs text-muted">Una reserva, una entrada, un documento: lo que no esté en la lista.</span>
    </button>
  );
}

export function ExtraRows({ files, members }: { files: PaperFile[]; members: string[] }) {
  if (!files.length) return null;
  return (
    <ul className="mt-2 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
      {files.map((f) => (
        <li key={f.id} className="p-4">
          <div className="break-words font-semibold">
            {extraOf(f)?.icon} {f.label}
          </div>
          <div className="mt-0.5 text-sm text-muted">{[extraPlace(f), `para ${people(f.who, members, joinEs)}`].filter(Boolean).join(" · ")}</div>
          <div className="mt-2">
            <FileLink f={f}>Abrir</FileLink>
          </div>
        </li>
      ))}
    </ul>
  );
}
