"use client";

// Las descargas del itinerario: la imagen de cada día y el PDF entero. Sirven para la recomendación y para un borrador.
import { useEffect, useState } from "react";
import { drawDayImage, type DayImageInput, type MapStyle } from "@/lib/dayImage";
import { cityPages, readMapStyle, type PlanSource } from "@/lib/itineraryPdf";
import { buildPdf } from "@/lib/pdf";
import type { Itinerary } from "@/lib/itinerary";
import type { CityId, Trip } from "@/lib/types";
import { cx } from "@/lib/ui";

// La imagen del día (JPG): mapa con el recorrido y la lista. Se ve en la app o se descarga directo.
export function DayImage(props: DayImageInput) {
  const [style, setStyle] = useState<MapStyle>(() => {
    try {
      return (localStorage.getItem("viaje:estilo-mapa") as MapStyle) || "oscuro";
    } catch {
      return "oscuro";
    }
  });
  const [img, setImg] = useState<{ key: string; url: string; blob: Blob } | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<"ver" | "bajar" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = JSON.stringify([
    style,
    props.person,
    props.day.day.date,
    props.day.entries.map((e) => [e.start, e.kind === "visita" ? e.r.card.id : "l", e.notes]),
    props.day.night?.r.card.id,
    props.day.night?.notes,
    props.day.splits?.map((s) => s.plans.map((p) => [p.v.r.card.id, p.who, p.v.notes])),
  ]);
  // Si cambia el itinerario (otra persona, volver a generar), la imagen vieja ya no sirve.
  const current = img?.key === key ? img : null;
  useEffect(() => () => void (img && URL.revokeObjectURL(img.url)), [img]);
  const fileName = `itinerario-${props.day.day.date}${props.person ? "-" + props.person.toLowerCase() : ""}.jpg`;

  async function get() {
    if (current) return current;
    const blob = await drawDayImage({ ...props, style });
    const made = { key, url: URL.createObjectURL(blob), blob };
    setImg(made);
    return made;
  }
  async function run(kind: "ver" | "bajar") {
    setBusy(kind);
    setErr(null);
    try {
      const made = await get();
      if (kind === "ver") setShow(true);
      else {
        const a = document.createElement("a");
        a.href = made.url;
        a.download = fileName;
        a.click();
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function share() {
    if (!current) return;
    const file = new File([current.blob], fileName, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: props.title }).catch(() => {});
  }
  const canShare = typeof navigator !== "undefined" && !!navigator.canShare;
  const visible = show && current;
  function pickStyle(s: MapStyle) {
    setStyle(s);
    try {
      localStorage.setItem("viaje:estilo-mapa", s);
    } catch {}
    if (show) setShow(false);
  }

  return (
    <div className="space-y-2 border-t border-line p-4">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">Mapa:</span>
        {(["oscuro", "color"] as MapStyle[]).map((s) => (
          <button
            key={s}
            onClick={() => pickStyle(s)}
            className={cx("rounded-full px-3 py-1 font-semibold", style === s ? "bg-white text-black" : "bg-white/10")}
          >
            {s === "oscuro" ? "🌙 Oscuro" : "🎨 Color"}
          </button>
        ))}
      </div>
      {visible && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={current.url} alt={`Recorrido del ${props.title}`} className="w-full rounded-2xl" />
      )}
      <div className={cx("grid gap-2", visible && canShare ? "grid-cols-3" : "grid-cols-2")}>
        <button
          onClick={() => (visible ? setShow(false) : run("ver"))}
          disabled={!!busy}
          className="rounded-2xl bg-white/10 py-3 font-semibold disabled:opacity-50"
        >
          {busy === "ver" ? "Dibujando…" : visible ? "Ocultar" : "🖼️ Ver imagen"}
        </button>
        <button onClick={() => run("bajar")} disabled={!!busy} className="rounded-2xl bg-accent py-3 font-bold disabled:opacity-50">
          {busy === "bajar" ? "Dibujando…" : "⬇️ Descargar"}
        </button>
        {visible && canShare && (
          <button onClick={share} className="rounded-2xl bg-white/10 py-3 font-semibold">
            📤 Compartir
          </button>
        )}
      </div>
      {err && <p className="text-sm text-no">{err}</p>}
    </div>
  );
}

// Descarga el itinerario entero en PDF: portada con el resumen y una página por día (con su mapa).
// Armarlo lleva unos segundos, y hay navegadores (el del iPhone, los de adentro de otras apps) que para entonces ya no
// dejan bajar nada solo: por eso, además de intentarlo, queda a mano para guardarlo, abrirlo o compartirlo con un toque.
// compact: un botón chico, para una barra de herramientas.
export function DownloadAll({ plan, trip, city, draft, compact }: { plan: Itinerary; trip: Trip; city: CityId; draft?: PlanSource; compact?: boolean }) {
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ plan: Itinerary; url: string; blob: Blob } | null>(null);
  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made]);
  // Si el plan cambió (otra persona, una edición), el PDF que quedó armado ya no sirve.
  const ready = made?.plan === plan ? made : null;
  const name = `itinerario-${city}${plan.person ? "-" + plan.person.toLowerCase() : ""}.pdf`;
  const file = ready && typeof File !== "undefined" ? new File([ready.blob], name, { type: "application/pdf" }) : null;
  const canShare = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });

  async function run() {
    setErr(null);
    try {
      const pages = await cityPages(trip, city, plan, readMapStyle(), setStatus, draft);
      setStatus("Armando el PDF…");
      const blob = buildPdf(pages);
      const url = URL.createObjectURL(blob);
      setMade({ plan, url, blob });
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
    } catch (e) {
      setErr((e as Error).message || "No se pudo armar el PDF.");
    } finally {
      setStatus(null);
    }
  }
  const share = () => file && navigator.share({ files: [file], title: name }).catch(() => {});
  const label = `📄 Descargar ${draft?.final ? "el itinerario" : "todo el itinerario"}${plan.person ? ` de ${plan.person}` : ""} (PDF)`;

  if (compact)
    return (
      <span className="flex items-center gap-2">
        {ready && !status ? (
          <a href={ready.url} download={name} className="rounded-full bg-white px-3 py-1.5 text-sm font-bold text-black">
            ⬇️ Guardar el PDF
          </a>
        ) : (
          <button type="button" onClick={run} disabled={!!status} title={label} className="rounded-full bg-white px-3 py-1.5 text-sm font-bold text-black disabled:opacity-60">
            {status ?? `📄 PDF${plan.person ? ` de ${plan.person}` : ""}`}
          </button>
        )}
        {err && <span className="text-sm text-no">{err}</span>}
      </span>
    );

  return (
    <div>
      <button onClick={run} disabled={!!status} className="w-full rounded-2xl bg-white py-3 font-bold text-black disabled:opacity-60">
        {status ?? label}
      </button>
      {ready && !status && (
        <div className="mt-2 rounded-2xl bg-si/10 p-3 text-sm">
          <p>
            ✅ <b>El PDF está listo.</b> <span className="text-muted">Si no se bajó solo, tocá acá:</span>
          </p>
          <div className={cx("mt-2 grid gap-2", canShare ? "grid-cols-3" : "grid-cols-2")}>
            <a href={ready.url} download={name} className="rounded-xl bg-white py-2.5 text-center font-bold text-black">
              ⬇️ Guardar
            </a>
            <a href={ready.url} target="_blank" rel="noreferrer" className="rounded-xl bg-white/10 py-2.5 text-center font-semibold">
              👀 Abrir
            </a>
            {canShare && (
              <button type="button" onClick={share} className="rounded-xl bg-white/10 py-2.5 font-semibold">
                📤 Compartir
              </button>
            )}
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-sm text-no">{err}</p>}
    </div>
  );
}
