"use client";

// Lo que las filas pueden pedir: abrir la hoja para cargar un link o decir que no hace falta, borrar un link, deshacer
// un "no hace falta", agregar otra cosa. Lo provee PaperActions (actions.tsx).
import { createContext, useContext } from "react";
import type { Item, PaperFile } from "@/lib/papeles";

export type Mode = "link" | "skip";

export type Actions = {
  me: string | null;
  // member: de quién es la fila (la persona que se está mirando, o el casillero de la tabla). null en la vista del grupo.
  open: (it: Item, member: string | null, mode: Mode) => void;
  remove: (f: PaperFile) => void;
  unskip: (it: Item, member: string) => void;
  // Agregar algo que el viaje no pide. member: para quién se propone (la persona que se está mirando).
  add: (member: string | null) => void;
  // Si una parada del itinerario lleva comprobante: true sí, false no, null lo que diga la carta.
  need: (card: string, needs: boolean | null) => void;
};

export const PaperCtx = createContext<Actions | null>(null);
export const usePaperActions = () => useContext(PaperCtx);
