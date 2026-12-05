"use client";

import { useEffect, useState } from "react";

// Escenario fijo de 1920x1080 que se escala para entrar en cualquier pantalla (tele, compu o casteo).
export function Stage({ children }: { children: React.ReactNode }) {
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-black">
      <div className="relative shrink-0 overflow-hidden bg-bg" style={{ width: 1920, height: 1080, transform: `scale(${scale})`, opacity: scale ? 1 : 0 }}>
        {children}
      </div>
    </div>
  );
}
