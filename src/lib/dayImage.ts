"use client";

// Dibuja una imagen (JPG) de un día del itinerario: mapa con el recorrido numerado y la lista con horarios.
// Se arma en el navegador con un canvas y los mismos tiles de OpenStreetMap que el mapa de la app, sin librerías extra.
import { dayEnd, fmt, nightBreak, nightGo, type ItineraryDay, type Visit } from "./itinerary";
import { NOTE_ICON, type PlanNote } from "./notes";
import { MODE_ICON } from "./travel";
import { minutesLabel } from "./ui";

const W = 1080;
const M = 40; // margen
const MAP_W = W - M * 2;
const MAP_H = 860;
const HEADER = 230;
const TILE = 256;
const PAD = 90; // aire alrededor del recorrido dentro del mapa
const R = 30; // radio de los números

const C = {
  bg: "#0d0c12",
  card: "#17151f",
  line: "#2a2733",
  text: "#ffffff",
  muted: "#9f9cab",
  accent: "#ff6b3d",
  accent2: "#ff9a3d",
  night: "#8b5cf6",
  personal: "#f5b20b",
  base: "#22c55e",
};

type Pt = { lat: number; lng: number };
type XY = { x: number; y: number };

function project(p: Pt, z: number): XY {
  const s = TILE * 2 ** z;
  const sin = Math.sin((p.lat * Math.PI) / 180);
  return { x: ((p.lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Los mismos tiles de OpenStreetMap que usa el mapa de la app.
async function loadTile(z: number, x: number, y: number) {
  const n = 2 ** z;
  if (y < 0 || y >= n) return null;
  const tx = ((x % n) + n) % n;
  return loadImage(`https://tile.openstreetmap.org/${z}/${tx}/${y}.png`);
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// El mismo filtro que el mapa de la app (globals.css .map-tiles):
// invert(100%) hue-rotate(180deg) brightness(90%) contrast(85%) saturate(60%).
// Se hace a mano píxel por píxel porque ctx.filter no anda en todos los navegadores (Safari).
function darkFilter(data: Uint8ClampedArray) {
  const s = 0.6;
  for (let i = 0; i < data.length; i += 4) {
    let r = 1 - data[i] / 255;
    let g = 1 - data[i + 1] / 255;
    let b = 1 - data[i + 2] / 255;
    // hue-rotate(180deg)
    const hr = clamp(-0.574 * r + 1.43 * g + 0.144 * b);
    const hg = clamp(0.426 * r + 0.43 * g + 0.144 * b);
    const hb = clamp(0.426 * r + 1.43 * g - 0.856 * b);
    // brightness(90%) y contrast(85%)
    r = clamp((clamp(hr * 0.9) - 0.5) * 0.85 + 0.5);
    g = clamp((clamp(hg * 0.9) - 0.5) * 0.85 + 0.5);
    b = clamp((clamp(hb * 0.9) - 0.5) * 0.85 + 0.5);
    // saturate(60%)
    data[i] = 255 * clamp((0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b);
    data[i + 1] = 255 * clamp((0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b);
    data[i + 2] = 255 * clamp((0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b);
  }
}

// Versión color: el OpenStreetMap normal, apenas más vivo.
function colorFilter(data: Uint8ClampedArray) {
  const s = 1.25;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    data[i] = 255 * clamp(((0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b) * 0.97);
    data[i + 1] = 255 * clamp(((0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b) * 0.97);
    data[i + 2] = 255 * clamp(((0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b) * 0.97);
  }
}

export type MapStyle = "oscuro" | "color";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipsis(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

const font = (w: number, size: number) => `${w} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

export type DayImageInput = {
  day: ItineraryDay;
  title: string; // "Martes 19 de ene"
  subtitle: string; // "París · Llegada · 13:00 a 19:00"
  base: Pt & { label: string };
  person: string | null;
  tripName?: string;
  style?: MapStyle;
};

type Stop = { v: Visit; night: boolean; color: string };

export function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo crear la imagen"))), "image/jpeg", 0.92));
}

// ---------- Portada del PDF ----------

export type CoverInput = {
  tripName: string;
  cityName: string;
  person: string | null;
  range: string; // "19 al 22 de ene"
  stats: string[]; // chips: "11 de 11 matches", "~€121 por persona"
  days: { title: string; items: string[] }[];
  leftovers: { name: string; reason: string }[];
  mine: { name: string; reason: string }[];
};

export function renderCover(c: CoverInput): HTMLCanvasElement {
  // Alto según el contenido; se mide primero con un canvas de prueba.
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = font(500, 24);
  const wrap = (text: string, max: number, f: string) => {
    probe.font = f;
    const words = text.split(" ");
    const lines: string[] = [];
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (probe.measureText(t).width > max && line) {
        lines.push(line);
        line = w;
      } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  };
  type Block = { kind: "h"; text: string; color: string } | { kind: "p"; lines: string[]; f: string; color: string; gap: number };
  const blocks: Block[] = [];
  blocks.push({ kind: "h", text: "Día por día", color: C.text });
  for (const d of c.days) {
    blocks.push({ kind: "p", lines: [d.title], f: font(800, 30), color: C.accent, gap: 8 });
    blocks.push({ kind: "p", lines: wrap(d.items.length ? d.items.join(" · ") : "Día libre", W - M * 2, font(500, 24)), f: font(500, 24), color: C.muted, gap: 22 });
  }
  const left = (title: string, list: { name: string; reason: string }[], color: string) => {
    if (!list.length) return;
    blocks.push({ kind: "h", text: title, color });
    for (const l of list) {
      blocks.push({ kind: "p", lines: [l.name], f: font(800, 26), color: C.text, gap: 4 });
      blocks.push({ kind: "p", lines: wrap(l.reason, W - M * 2, font(500, 22)), f: font(500, 22), color: C.muted, gap: 16 });
    }
  };
  left("No entraron (del grupo)", c.leftovers, "#f87171");
  left(c.person ? `Lo de ${c.person} que no entró` : "", c.mine, "#fbbf24");

  let h = 420;
  for (const b of blocks) h += b.kind === "h" ? 80 : b.lines.length * (parseInt(b.f.split(" ")[1]) + 10) + b.gap;
  h += 80;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = Math.max(h, 1400);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, canvas.height);
  const glow = ctx.createRadialGradient(W * 0.2, 0, 10, W * 0.2, 0, 900);
  glow.addColorStop(0, "rgba(255,107,61,0.35)");
  glow.addColorStop(1, "rgba(255,107,61,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 800);

  ctx.fillStyle = C.accent;
  ctx.font = font(900, 28);
  ctx.fillText(c.tripName.toUpperCase(), M, 90);
  ctx.fillStyle = C.text;
  ctx.font = font(900, 92);
  ctx.fillText(c.cityName, M, 200);
  ctx.font = font(800, 40);
  ctx.fillStyle = "#ffd2c2";
  ctx.fillText(c.person ? `Itinerario de ${c.person}` : "Itinerario del grupo", M, 260);
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 28);
  ctx.fillText(c.range, M, 306);

  // Chips
  let x = M;
  let y = 340;
  ctx.font = font(700, 22);
  for (const s of c.stats) {
    const w = ctx.measureText(s).width + 32;
    if (x + w > W - M) {
      x = M;
      y += 54;
    }
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    roundRect(ctx, x, y, w, 42, 21);
    ctx.fill();
    ctx.fillStyle = C.text;
    ctx.fillText(s, x + 16, y + 29);
    x += w + 10;
  }

  y += 100;
  for (const b of blocks) {
    if (b.kind === "h") {
      if (!b.text) continue;
      ctx.fillStyle = C.line;
      ctx.fillRect(M, y - 34, W - M * 2, 2);
      ctx.fillStyle = b.color;
      ctx.font = font(900, 38);
      ctx.fillText(b.text, M, y + 18);
      y += 80;
      continue;
    }
    ctx.fillStyle = b.color;
    ctx.font = b.f;
    const size = parseInt(b.f.split(" ")[1]);
    for (const line of b.lines) {
      ctx.fillText(line, M, y);
      y += size + 10;
    }
    y += b.gap;
  }
  return canvas;
}

export async function drawDayImage(input: DayImageInput): Promise<Blob> {
  return toJpeg(await renderDay(input));
}

export async function renderDay({ day, title, subtitle, base, person, tripName, style = "oscuro" }: DayImageInput): Promise<HTMLCanvasElement> {
  const visits = day.entries.filter((e): e is Visit => e.kind === "visita");
  const colorOf = (v: Visit, night: boolean) => (night ? C.night : v.personal ? C.personal : C.accent);
  const stops: Stop[] = [
    ...visits.map((v) => ({ v, night: false, color: colorOf(v, false) })),
    ...(day.night ? [{ v: day.night, night: true, color: C.night }] : []),
  ];
  // Si esa noche duermen en otro lado, la vuelta es ahí y se marca aparte.
  const bed = day.day.sleep;
  const pts: Pt[] = [base, ...stops.map((s) => ({ lat: s.v.r.card.lat, lng: s.v.r.card.lng })), ...(bed ? [bed] : [])];

  // Zoom fraccionario: el recorrido ocupa todo el mapa. Se bajan tiles del zoom entero de arriba y se achican (quedan nítidos).
  const p0 = pts.map((p) => project(p, 0));
  const spanX = Math.max(...p0.map((p) => p.x)) - Math.min(...p0.map((p) => p.x));
  const spanY = Math.max(...p0.map((p) => p.y)) - Math.min(...p0.map((p) => p.y));
  const fit = Math.min((MAP_W - PAD * 2) / Math.max(spanX, 1e-9), (MAP_H - PAD * 2) / Math.max(spanY, 1e-9));
  const zf = Math.max(3, Math.min(16, Math.log2(fit)));
  const zt = Math.ceil(zf);
  const k = 2 ** (zf - zt); // escala de dibujo de los tiles (≤ 1)
  const pz = pts.map((p) => project(p, zt));
  const cx = (Math.max(...pz.map((p) => p.x)) + Math.min(...pz.map((p) => p.x))) / 2;
  const cy = (Math.max(...pz.map((p) => p.y)) + Math.min(...pz.map((p) => p.y))) / 2;
  const MX = M;
  const MY = HEADER;
  const toXY = (p: Pt): XY => {
    const q = project(p, zt);
    return { x: MX + MAP_W / 2 + (q.x - cx) * k, y: MY + MAP_H / 2 + (q.y - cy) * k };
  };

  // Filas de la lista
  type Row = { at: number; time: string; label: string; detail: string; color: string; num: string; muted?: boolean; notes?: PlanNote[] };
  const rows: Row[] = [];
  let n = 0;
  for (const e of day.entries) {
    if (e.kind === "almuerzo") {
      const len = minutesLabel(e.end - e.start);
      if (e.own) rows.push({ at: e.start, time: `${fmt(e.start)}–${fmt(e.end)}`, label: e.own, detail: len, color: "#4a7fb5", num: "✏️", notes: e.notes });
      else rows.push({ at: e.start, time: fmt(e.start), label: "Almuerzo", detail: e.near ? `${len} · cerca de ${e.near}` : len, color: "#3a3646", num: "🍽", muted: true, notes: e.notes });
      continue;
    }
    n++;
    const how = e.travel ? `${MODE_ICON[e.travel.mode]} ${e.travel.minutes} min · ` : "";
    const extra = e.personal ? (e.personal.length ? ` · con ${e.personal.join(", ")}` : " · por tu cuenta") : "";
    rows.push({
      at: e.start,
      time: e.fullDay ? "Todo el día" : `${fmt(e.start)}–${fmt(e.end)}`,
      label: `${e.r.card.emoji} ${e.r.card.name}`,
      detail: `${how}${e.variantLabel ?? e.r.card.tagline}${extra}`,
      color: colorOf(e, false),
      num: String(n),
      notes: e.notes,
    });
  }
  const basePt: [number, number] = [base.lat, base.lng];
  const brk = nightBreak(day, basePt);
  const end = dayEnd(day, basePt);
  if (day.night && brk) {
    rows.push({ at: brk.backAt, time: fmt(brk.backAt), label: "Vuelta al alojamiento", detail: `${MODE_ICON[brk.back.mode]} ${brk.back.minutes} min · descanso hasta la noche`, color: C.base, num: "🏠", muted: true });
    rows.push({ at: brk.leaveAt, time: fmt(brk.leaveAt), label: `Salida hacia ${day.night.r.card.name}`, detail: `${MODE_ICON[brk.go.mode]} ${brk.go.minutes} min`, color: C.base, num: "🏠", muted: true });
  }
  // Sin pasar por el alojamiento: a qué hora salir para llegar a lo de la noche.
  const go = nightGo(day, basePt);
  if (day.night && go) {
    rows.push({ at: go.leaveAt, time: fmt(go.leaveAt), label: `Salida hacia ${day.night.r.card.name}`, detail: `${go.go.minutes} min`, color: "#3a3646", num: MODE_ICON[go.go.mode], muted: true });
  }
  if (day.night) {
    n++;
    rows.push({
      at: day.night.start,
      time: fmt(day.night.start),
      label: `${day.night.r.card.emoji} ${day.night.r.card.name}`,
      detail: `A la noche${day.night.personal ? (day.night.personal.length ? ` · con ${day.night.personal.join(", ")}` : " · por tu cuenta") : ""}`,
      color: C.night,
      num: String(n),
      notes: day.night.notes,
    });
  }
  // En el del grupo: los ratos en que se separan, cada plan con los que van.
  for (const s of day.splits ?? [])
    for (const p of s.plans)
      rows.push({ at: p.v.start, time: `${fmt(p.v.start)}–${fmt(p.v.end)}`, label: `${p.v.r.card.emoji} ${p.v.r.card.name}`, detail: `${s.plans.length > 1 ? "Se dividen" : "Van"}: ${p.who.join(", ")}`, color: C.personal, num: "⇄", notes: p.v.notes });
  // En un borrador: los traslados del viaje de ese día (llegar, ir a la terminal).
  for (const f of day.fixed ?? []) rows.push({ at: f.start, time: `${fmt(f.start)}–${fmt(f.end)}`, label: f.label, detail: "Sale del viaje: no se mueve", color: "#3a3646", num: f.icon, muted: true });
  if (end) rows.push({ at: end.at, time: fmt(end.at), label: day.day.sleep ? "Al alojamiento nuevo" : "Vuelta al alojamiento", detail: `${MODE_ICON[end.back.mode]} ${Math.max(end.back.minutes, 5)} min`, color: C.base, num: "🏠", muted: true });
  rows.sort((a, b) => a.at - b.at); // las divisiones, en su lugar del día
  if (!rows.length) rows.push({ at: 0, time: "", label: "Día libre", detail: "No hay nada con quórum que abra este día.", color: "#3a3646", num: "·", muted: true });

  const ROW = 96;
  const NOTE_H = 34; // cada nota es un renglón más abajo del detalle
  const rowH = (r: Row) => ROW + (r.notes?.length ?? 0) * NOTE_H;
  const listTop = HEADER + MAP_H + 36;
  const H = listTop + rows.reduce((sum, r) => sum + rowH(r), 0) + 90;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";

  // Fondo con un brillo suave arriba
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.15, 0, 10, W * 0.15, 0, 700);
  glow.addColorStop(0, "rgba(255,107,61,0.28)");
  glow.addColorStop(1, "rgba(255,107,61,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 600);

  // Encabezado
  ctx.fillStyle = C.accent;
  ctx.font = font(800, 24);
  const kicker = person ? `ITINERARIO DE ${person.toUpperCase()}` : "ITINERARIO DEL GRUPO";
  ctx.fillText(kicker.split("").join(String.fromCharCode(8202)), M, 70);
  ctx.fillStyle = C.text;
  ctx.font = font(900, 66);
  ctx.fillText(title, M, 144);
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 28);
  ctx.fillText(subtitle, M, 192);

  // Mapa en una tarjeta redondeada
  ctx.save();
  roundRect(ctx, MX, MY, MAP_W, MAP_H, 36);
  ctx.clip();
  ctx.fillStyle = "#1b1b1f";
  ctx.fillRect(MX, MY, MAP_W, MAP_H);
  const size = TILE * k;
  const left = cx - MAP_W / 2 / k;
  const top = cy - MAP_H / 2 / k;
  const minTx = Math.floor(left / TILE);
  const maxTx = Math.floor((left + MAP_W / k) / TILE);
  const minTy = Math.floor(top / TILE);
  const maxTy = Math.floor((top + MAP_H / k) / TILE);
  const jobs: Promise<void>[] = [];
  for (let tx = minTx; tx <= maxTx; tx++)
    for (let ty = minTy; ty <= maxTy; ty++)
      jobs.push(
        loadTile(zt, tx, ty).then((t) => {
          if (!t) return;
          const x = Math.floor(MX + MAP_W / 2 + (tx * TILE - cx) * k);
          const y = Math.floor(MY + MAP_H / 2 + (ty * TILE - cy) * k);
          const sz = Math.ceil(size) + 1;
          ctx.drawImage(t, x, y, sz, sz);
        }),
      );
  await Promise.all(jobs);
  try {
    const area = ctx.getImageData(MX, MY, MAP_W, MAP_H);
    (style === "color" ? colorFilter : darkFilter)(area.data);
    ctx.putImageData(area, MX, MY);
  } catch {
    // Si el navegador no deja leer los píxeles, queda el mapa sin filtro.
  }
  // Viñeta para que el borde no compita con el recorrido
  const vig = ctx.createRadialGradient(MX + MAP_W / 2, MY + MAP_H / 2, MAP_H * 0.35, MX + MAP_W / 2, MY + MAP_H / 2, MAP_W * 0.75);
  vig.addColorStop(0, "rgba(13,12,18,0)");
  vig.addColorStop(1, style === "color" ? "rgba(13,12,18,0.22)" : "rgba(13,12,18,0.55)");
  ctx.fillStyle = vig;
  ctx.fillRect(MX, MY, MAP_W, MAP_H);

  // Recorrido: borde blanco y color encima; punteado cuando es en transporte
  const real = [toXY(base), ...stops.map((s) => toXY({ lat: s.v.r.card.lat, lng: s.v.r.card.lng }))];
  const home = bed ? toXY(bed) : real[0];
  // Vuelta al alojamiento: línea fina gris punteada.
  const drawReturn = (a: XY, b: XY) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 4) return;
    ctx.setLineDash([10, 12]);
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (real.length > 1) drawReturn(real[real.length - 1], home);
  for (let i = 1; i < real.length; i++) {
    let a = real[i - 1];
    const b = real[i];
    const s = stops[i - 1];
    // Si antes de la noche se pasa por el alojamiento, se dibuja la vuelta y se sale de nuevo desde ahí.
    if (s.night && brk) {
      drawReturn(a, home);
      a = home;
    }
    const walking = !s.v.travel || s.v.travel.mode === "caminando";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(walking ? [] : [22, 16]);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.setLineDash([]);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > R * 3) {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(ang) * 20, my + Math.sin(ang) * 20);
      ctx.lineTo(mx + Math.cos(ang + 2.4) * 18, my + Math.sin(ang + 2.4) * 18);
      ctx.lineTo(mx + Math.cos(ang - 2.4) * 18, my + Math.sin(ang - 2.4) * 18);
      ctx.closePath();
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = s.color;
      ctx.stroke();
    }
  }

  // Posiciones de los marcadores: si se pisan, se separan (y queda una rayita al punto real)
  const marks: XY[] = [...real, ...(bed ? [home] : [])].map((p) => ({ ...p }));
  for (let it = 0; it < 120; it++) {
    let moved = false;
    for (let i = 0; i < marks.length; i++)
      for (let j = i + 1; j < marks.length; j++) {
        const dx = marks[j].x - marks[i].x;
        const dy = marks[j].y - marks[i].y;
        const d = Math.hypot(dx, dy);
        const min = R * 2 + 10;
        if (d < min) {
          const ux = d ? dx / d : Math.cos(j);
          const uy = d ? dy / d : Math.sin(j);
          const push = (min - d) / 2 + 0.5;
          marks[i].x -= ux * push;
          marks[i].y -= uy * push;
          marks[j].x += ux * push;
          marks[j].y += uy * push;
          moved = true;
        }
      }
    for (const m of marks) {
      m.x = Math.min(Math.max(m.x, MX + R + 8), MX + MAP_W - R - 8);
      m.y = Math.min(Math.max(m.y, MY + R + 8), MY + MAP_H - R - 8);
    }
    if (!moved) break;
  }

  const drawMarker = (m: XY, p: XY, color: string, text: string, square = false) => {
    if (Math.hypot(m.x - p.x, m.y - p.y) > 4) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(m.x, m.y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = color;
    if (square) roundRect(ctx, m.x - R, m.y - R, R * 2, R * 2, 16);
    else {
      ctx.beginPath();
      ctx.arc(m.x, m.y, R, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = font(900, square ? 30 : 30);
    ctx.fillText(text, m.x, m.y + 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  };
  // Del último al primero, así el 1 queda arriba
  for (let i = stops.length - 1; i >= 0; i--) drawMarker(marks[i + 1], real[i + 1], stops[i].color, String(i + 1));
  drawMarker(marks[0], real[0], C.base, "🏠", true);
  if (bed) drawMarker(marks[marks.length - 1], home, C.base, "🛏️", true);

  // Atribución (obligatoria)
  ctx.font = font(600, 17);
  const attr = "© OpenStreetMap contributors";
  const aw = ctx.measureText(attr).width + 24;
  ctx.fillStyle = "rgba(13,12,18,0.75)";
  roundRect(ctx, MX + MAP_W - aw - 14, MY + MAP_H - 42, aw, 30, 10);
  ctx.fill();
  ctx.fillStyle = "#d4d4d8";
  ctx.fillText(attr, MX + MAP_W - aw - 2, MY + MAP_H - 21);
  ctx.restore();

  // Borde de la tarjeta del mapa
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  roundRect(ctx, MX, MY, MAP_W, MAP_H, 36);
  ctx.stroke();

  // Lista
  let y = listTop;
  rows.forEach((r, i) => {
    const h = rowH(r);
    // Conector vertical entre números (línea de tiempo)
    if (i < rows.length - 1) {
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(M + 32, y + 32 + 30);
      ctx.lineTo(M + 32, y + h + 32 - 30);
      ctx.stroke();
    }
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(M + 32, y + 32, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = font(900, r.num.length > 1 ? 22 : 26);
    ctx.fillText(r.num, M + 32, y + 34);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    const tx = M + 84;
    ctx.font = font(800, 22);
    const tw = r.time ? ctx.measureText(r.time).width + 24 : 0;
    if (r.time) {
      ctx.fillStyle = r.muted ? "#26232f" : "rgba(255,107,61,0.16)";
      roundRect(ctx, tx, y + 14, tw, 36, 18);
      ctx.fill();
      ctx.fillStyle = r.muted ? C.muted : r.color === C.night ? "#c4b5fd" : r.color === C.personal ? "#fcd34d" : "#ffb59a";
      ctx.fillText(r.time, tx + 12, y + 40);
    }
    ctx.fillStyle = r.muted ? C.muted : C.text;
    ctx.font = font(800, 30);
    ctx.fillText(ellipsis(ctx, r.label, W - M - (tx + tw + 16) - 10), tx + tw + 16, y + 43);
    ctx.fillStyle = C.muted;
    ctx.font = font(500, 22);
    ctx.fillText(ellipsis(ctx, r.detail, W - M - tx - 10), tx, y + 78);
    // Lo anotado: la nota del borrador y la de la carta, un renglón cada una.
    ctx.fillStyle = "#bae6fd";
    ctx.font = font(600, 22);
    (r.notes ?? []).forEach((note, k) => {
      const text = `${NOTE_ICON[note.scope]} ${note.text.replace(/\s*\n+\s*/g, " · ")}`;
      ctx.fillText(ellipsis(ctx, text, W - M - tx - 10), tx, y + 78 + NOTE_H * (k + 1));
    });
    y += h;
  });

  // Pie
  ctx.fillStyle = C.line;
  ctx.fillRect(M, y + 10, W - M * 2, 2);
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 19);
  ctx.fillText("━ caminando    ┅ en transporte    Recorrido en línea recta, no por calles.", M, y + 48);
  if (tripName) {
    ctx.fillStyle = C.accent;
    ctx.font = font(900, 20);
    const tw = ctx.measureText(tripName).width;
    ctx.fillText(tripName, W - M - tw, y + 48);
  }

  return canvas;
}
