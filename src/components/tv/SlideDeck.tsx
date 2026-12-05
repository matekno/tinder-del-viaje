"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";

type Props = { slides: React.ReactNode[]; onEnd?: () => void; onBack?: () => void; label?: string };

// Se avanza con flechas, barra espaciadora o clic. Los botones adentro de una slide frenan el clic.
export function SlideDeck({ slides, onEnd, onBack, label }: Props) {
  const [i, setI] = useState(0);
  const next = useCallback(() => {
    if (i < slides.length - 1) setI(i + 1);
    else onEnd?.();
  }, [i, slides.length, onEnd]);
  const prev = useCallback(() => {
    if (i > 0) setI(i - 1);
    else onBack?.();
  }, [i, onBack]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", " ", "PageDown", "Enter"].includes(e.key)) {
        e.preventDefault();
        next();
      } else if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) {
        e.preventDefault();
        prev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  return (
    <div className="absolute inset-0 cursor-pointer select-none" onClick={next}>
      <AnimatePresence mode="wait">
        <motion.div
          key={i}
          className="absolute inset-0"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -40 }}
          transition={{ duration: 0.35 }}
        >
          {slides[i]}
        </motion.div>
      </AnimatePresence>
      <div className="pointer-events-none absolute bottom-8 right-10 flex items-center gap-4 text-[22px] font-semibold text-white/40">
        {label && <span>{label}</span>}
        <span className="tabular-nums">
          {i + 1}/{slides.length}
        </span>
      </div>
      <div className="absolute bottom-0 left-0 h-1.5 bg-accent transition-all duration-300" style={{ width: `${((i + 1) / slides.length) * 100}%` }} />
    </div>
  );
}

export function stop(e: React.MouseEvent) {
  e.stopPropagation();
}
