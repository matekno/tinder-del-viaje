"use client";

// Cómo ir de un lugar a otro: lo que conviene, qué tomar, las otras formas y el link para verlo en Google Maps.
import { Fragment } from "react";
import { MODE_ICON, carSaves, type Travel } from "@/lib/travel";
import { cx } from "@/lib/ui";

type LatLng = [number, number];

const maps = (a: LatLng, b: LatLng, mode: Travel["mode"]) =>
  `https://www.google.com/maps/dir/?api=1&origin=${a.join(",")}&destination=${b.join(",")}&travelmode=${mode === "caminando" ? "walking" : "transit"}`;

const lineName = (name: string) => (/^\d+$/.test(name) ? `Línea ${name}` : name);

export function HowToGo({ t, from, to, people, className }: { t: Travel; from?: LatLng; to?: LatLng; people?: number; className?: string }) {
  const saves = carSaves(t);
  const bus = t.mode === "transporte" && t.rides?.length === 0; // sin `rides`: guardado antes de calcular con estaciones
  const others: string[] = [];
  if (t.mode === "transporte" && t.walk != null && t.walk <= 60) others.push(`🚶 ${t.walk} min a pie`);
  if (t.mode === "caminando" && t.transit != null) others.push(`🚇 ${t.transit} min en transporte`);
  if (!saves && t.car != null && t.minutes > 15) others.push(`🚕 ${t.car} min en auto`);
  return (
    <div className={cx("min-w-0 flex-1 text-xs text-muted", className)}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <b className="whitespace-nowrap text-white/90">
          {bus ? "🚌" : MODE_ICON[t.mode]} {t.minutes || t.walk} min
        </b>
        {t.mode === "caminando" && <span>caminando</span>}
        {t.mode === "tren" && <span>en tren (aproximado)</span>}
        {bus && <span>en bus (no hay una línea que convenga)</span>}
        {t.rides?.map((r, i) => (
          <Fragment key={i}>
            {i === 0 && <span>{r.from}</span>}
            <span className="whitespace-nowrap rounded px-1.5 py-px text-[10px] font-bold" style={{ background: r.color, color: r.dark ? "#111" : "#fff" }}>
              {lineName(r.line)}
            </span>
            <span>{r.to}</span>
          </Fragment>
        ))}
      </div>
      {saves > 0 && (
        <div className="mt-0.5 font-semibold text-must">
          🚕 En auto son {t.car} min: ganan unos {Math.round(saves / 5) * 5}
          {people && people > 4 ? ` (son ${people}: dos autos)` : ""}
        </div>
      )}
      <div className="mt-0.5 flex flex-wrap gap-x-2">
        {others.map((x) => (
          <span key={x}>{x}</span>
        ))}
        {from && to && (
          <a href={maps(from, to, t.mode)} target="_blank" rel="noreferrer" className="font-semibold text-sky-300">
            Ver en Google Maps ↗
          </a>
        )}
      </div>
    </div>
  );
}
