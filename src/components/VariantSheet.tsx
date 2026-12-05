"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { Card, VoteValue } from "@/lib/types";
import { VOTES, minutesLabel } from "@/lib/ui";

type Props = {
  card: Card | null;
  value: VoteValue | null;
  current?: string | null;
  onPick: (variant: string | null) => void;
  onCancel: () => void;
};

export function VariantSheet({ card, value, current, onPick, onCancel }: Props) {
  return (
    <AnimatePresence>
      {card && value && (
        <motion.div className="fixed inset-0 z-50 flex items-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <button className="absolute inset-0 bg-black/60" onClick={onCancel} aria-label="Cancelar" />
          <motion.div
            className="relative mx-auto w-full max-w-md rounded-t-3xl border-t border-line bg-surface p-5 pb-8"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
          >
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-white/20" />
            <p className="text-sm font-semibold" style={{ color: VOTES[value].color }}>
              {VOTES[value].emoji} {VOTES[value].label}
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold leading-tight">¿Cómo querés hacer {card.name}?</h2>
            <p className="mt-1 text-sm text-muted">Elegí la opción que más te copa.</p>
            <div className="mt-4 space-y-2">
              {card.variants?.map((v) => (
                <motion.button
                  key={v.id}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => onPick(v.id)}
                  className={`w-full rounded-2xl border p-4 text-left ${current === v.id ? "border-accent bg-accent/15" : "border-line bg-surface-2"}`}
                >
                  <div className="text-lg font-bold leading-tight">{v.label}</div>
                  <div className="mt-0.5 text-sm text-muted">
                    {v.price.label} · {minutesLabel(v.duration.minutes)}
                  </div>
                  {v.note && <div className="mt-1 text-xs text-white/70">{v.note}</div>}
                </motion.button>
              ))}
            </div>
            <div className="mt-4 flex justify-between text-sm">
              <button onClick={onCancel} className="px-2 py-2 text-muted">
                Cancelar
              </button>
              <button onClick={() => onPick(null)} className="rounded-full bg-white/10 px-4 py-2 font-semibold">
                Cualquiera me viene bien
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
