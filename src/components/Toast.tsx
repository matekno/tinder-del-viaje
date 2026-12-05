"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef } from "react";

export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => close.current(), 3800);
    return () => clearTimeout(id);
  }, [message]);
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          initial={{ y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -40, opacity: 0 }}
          className="fixed inset-x-4 top-3 z-[60] mx-auto max-w-sm rounded-2xl border border-must/40 bg-[#2a2410] px-4 py-3 text-center text-sm font-semibold text-must shadow-2xl"
          onClick={onClose}
        >
          {message}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
