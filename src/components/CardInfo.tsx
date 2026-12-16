"use client";

// La carta del tinder (foto adelante, detalle atrás) para mirarla desde otra pantalla, sin votar.
// La pantalla se envuelve en CardInfoProvider y cualquier cosa de adentro la abre con InfoButton o useCardInfo.
import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { motion } from "framer-motion";
import type { Card, Trip } from "@/lib/types";
import { cx } from "@/lib/ui";
import { CardBack, CardFront } from "./CardFace";

const OpenCard = createContext<(card: Card) => void>(() => {});
export const useCardInfo = () => useContext(OpenCard);

export function CardInfoProvider({ zones, children }: { zones: Trip["zones"]; children: ReactNode }) {
  const [card, setCard] = useState<Card | null>(null);
  return (
    <OpenCard value={setCard}>
      {children}
      {card && <CardDialog card={card} zones={zones} onClose={() => setCard(null)} />}
    </OpenCard>
  );
}

// El circulito con la "i"; el tamaño y el color los pone cada uno.
export const INFO_DOT = "flex shrink-0 items-center justify-center rounded-full font-serif font-bold italic leading-none";

// La "i" de info. Va también adentro de cosas que se arrastran o se tocan: no les pasa el toque.
export function InfoButton({ card, className = "h-6 w-6 text-sm" }: { card: Card; className?: string }) {
  const open = useCardInfo();
  return (
    <button
      type="button"
      title="Ver foto e info"
      aria-label={`Ver foto e info de ${card.name}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        open(card);
      }}
      className={cx(INFO_DOT, "bg-white/15 hover:bg-white/30", className)}
    >
      i
    </button>
  );
}

const FACE: CSSProperties = { backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" };

function CardDialog({ card, zones, onClose }: { card: Card; zones: Trip["zones"]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [flipped, setFlipped] = useState(false);

  // Un <dialog> de verdad: queda arriba de todo (mapa y hojas incluidas), se cierra con Esc y devuelve el foco.
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={card.name}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      // Las teclas no llegan al editor de atrás (Supr borra el bloque elegido, las flechas lo mueven).
      onKeyDown={(e) => e.stopPropagation()}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none flex-col items-center justify-center gap-3 overflow-hidden bg-black/80 p-4 text-[#f6f3fa] outline-none"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 16px)" }}
    >
      <motion.div
        className="max-h-[720px] min-h-0 w-full max-w-md flex-1 cursor-pointer"
        style={{ perspective: 1400 }}
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.18 }}
        onClick={() => setFlipped((f) => !f)}
      >
        <motion.div className="relative h-full w-full" style={{ transformStyle: "preserve-3d" }} initial={false} animate={{ rotateY: flipped ? 180 : 0 }} transition={{ duration: 0.45 }}>
          <div className="absolute inset-0" style={FACE} inert={flipped}>
            <CardFront card={card} zones={zones} />
          </div>
          <div className="absolute inset-0" style={{ ...FACE, transform: "rotateY(180deg)" }} inert={!flipped}>
            <CardBack card={card} zones={zones} />
          </div>
        </motion.div>
      </motion.div>
      <div className="flex w-full max-w-md shrink-0 gap-2">
        <button type="button" onClick={() => setFlipped((f) => !f)} className="flex-1 rounded-2xl bg-surface-2 py-3 font-semibold">
          {flipped ? "🖼️ Ver la foto" : "ℹ️ Ver el detalle"}
        </button>
        <button type="button" onClick={onClose} className="flex-1 rounded-2xl bg-white py-3 font-bold text-black">
          Cerrar
        </button>
      </div>
    </dialog>
  );
}
