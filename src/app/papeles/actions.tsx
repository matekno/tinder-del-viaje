"use client";

// Lo que cada uno marca desde la app: el link de lo que subió a Drive, que algo no le hace falta, o borrar un link mal
// cargado, o agregar algo que el viaje no pide. Se guarda en la base y la página se vuelve a leer: aparece al instante, sin tocar el repo ni publicar.
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { Toast } from "@/components/Toast";
import { sendJSON } from "@/lib/client";
import type { Item, Papeles } from "@/lib/papeles";
import { PaperCtx, type Actions, type Mode } from "./context";
import { ExtraSheet } from "./ExtraSheet";
import { PaperSheet } from "./PaperSheet";

const WHO_FIRST = "Primero elegí quién sos, en la pantalla de inicio.";

type Props = { me: string | null; members: string[]; items: Item[]; papeles: Papeles; children: React.ReactNode };

export function PaperActions({ me, members, items, papeles, children }: Props) {
  const router = useRouter();
  const [sheet, setSheet] = useState<{ key: string; member: string | null; mode: Mode } | null>(null);
  const [extra, setExtra] = useState<{ member: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  // El papel se busca en cada render: cuando vuelve la página con lo nuevo, la hoja ya lo muestra.
  const it = sheet ? (items.find((x) => x.key === sheet.key) ?? null) : null;

  // Manda el cambio y, cuando la base respondió, vuelve a leer la página. Mientras tanto queda "Guardando…".
  const send = (url: string, method: string, payload: object, onError: (msg: string) => void, done?: () => void) =>
    startTransition(async () => {
      try {
        await sendJSON(url, method, { ...payload, by: me });
      } catch (e) {
        onError((e as Error).message);
        return;
      }
      startTransition(() => {
        router.refresh();
        done?.();
      });
    });

  const actions: Actions = {
    me,
    open: (x, member, mode) => {
      if (!me) return setToast(WHO_FIRST);
      setError(null);
      setSheet({ key: x.key, member, mode });
    },
    remove: (f) => {
      if (!me) return setToast(WHO_FIRST);
      send("/api/papeles/links", "DELETE", { id: f.id }, setToast);
    },
    unskip: (x, member) => {
      if (!me) return setToast(WHO_FIRST);
      send("/api/papeles/no-hace-falta", "DELETE", { paper: x.key, member }, setToast);
    },
    need: (card, needs) => {
      if (!me) return setToast(WHO_FIRST);
      send("/api/papeles/comprobantes", "PUT", { card, needs }, setToast);
    },
    add: (member) => {
      if (!me) return setToast(WHO_FIRST);
      setError(null);
      setExtra({ member });
    },
  };

  const close = useCallback(() => setSheet(null), []);
  const closeExtra = useCallback(() => setExtra(null), []);

  return (
    <PaperCtx.Provider value={actions}>
      {children}
      <Toast message={toast} onClose={() => setToast(null)} />
      <PaperSheet
        it={it}
        target={sheet?.member ?? null}
        mode={sheet?.mode ?? "link"}
        me={me ?? ""}
        members={members}
        papeles={papeles}
        busy={busy}
        error={error}
        onMode={(mode) => {
          setError(null);
          setSheet((s) => (s ? { ...s, mode } : s));
        }}
        onClose={close}
        onLink={(p) => {
          setError(null);
          send("/api/papeles/links", "POST", { paper: it?.key, ...p }, setError, close);
        }}
        onSkip={(p) => {
          setError(null);
          send("/api/papeles/no-hace-falta", "PUT", { paper: it?.key, ...p }, setError, close);
        }}
      />
      <ExtraSheet
        open={!!extra}
        target={extra?.member ?? null}
        me={me ?? ""}
        members={members}
        papeles={papeles}
        busy={busy}
        error={error}
        onClose={closeExtra}
        onSave={(p) => {
          setError(null);
          send("/api/papeles/otros", "POST", p, setError, () => {
            closeExtra();
            setToast(`Listo: "${p.title}" quedó en Otros papeles.`);
          });
        }}
      />
    </PaperCtx.Provider>
  );
}
