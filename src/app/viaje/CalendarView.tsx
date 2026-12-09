"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { AvatarStack, Face } from "@/components/Avatar";
import { addDays, alertDates, buildCalendar, dayGroups, placeStyle, tripDays, type CalBar, type Calendar, type DayGroup } from "@/lib/calendar";
import type { Journey } from "@/lib/journey";
import { cx, joinEs, memberColor } from "@/lib/ui";
import { EventRow, LEG_ICON, NightRow, longDate, monthShort, shortDate, type WithLabel } from "./rows";

const DOW = ["DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB"];
const HOME = "Buenos Aires";
const HEAD = 24; // la franja con el número del día
const GAP = 4;
const nightsLabel = (n: number) => (n === 1 ? "1 noche" : `${n} noches`);

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// who: una persona, o null para ver a todos.
export function CalendarView({ journey, members, who, me }: { journey: Journey; members: string[]; who: string | null; me: string | null }) {
  const [sel, setSel] = useState<string | null>(null);
  const [today] = useState(localToday);
  const all = useMemo(() => tripDays(journey, who ? [who] : members), [journey, members, who]);
  const cal = useMemo(() => buildCalendar(journey, all), [journey, all]);
  const alerts = useMemo(() => alertDates(all), [all]);
  const picked = sel && sel >= cal.from && sel <= cal.to ? sel : null;
  const groups = useMemo(() => (picked ? dayGroups(all, picked) : []), [all, picked]);
  const solo = !!who;
  const total = journey.members.length;
  const rowH = solo ? 32 : 24;

  // En el teléfono el detalle se abre debajo de la semana: que quede a la vista.
  useEffect(() => {
    if (picked && !window.matchMedia("(min-width: 1024px)").matches) document.getElementById("detalle-dia")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [picked]);

  const pick = (date: string) => setSel((s) => (s === date ? null : date));
  const step = (n: number) => {
    const next = addDays(picked!, n);
    if (next >= cal.from && next <= cal.to) setSel(next);
  };
  const selWeek = picked ? Math.floor((Date.parse(`${picked}T12:00:00Z`) - Date.parse(`${cal.first}T12:00:00Z`)) / (7 * 86400000)) : -1;
  const detail = picked && <DayDetail date={picked} groups={groups} total={total} members={members} solo={solo} onClose={() => setSel(null)} onStep={step} first={picked === cal.from} last={picked === cal.to} />;

  return (
    <>
      <section className="px-4 pb-1 pt-1">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-2xl font-extrabold">{who ? (who === me ? "Tu viaje" : `El viaje de ${who}`) : "El viaje de todos"}</h1>
          <span className="shrink-0 text-sm font-semibold text-muted">
            {shortDate(cal.from)} → {shortDate(cal.to)}
          </span>
        </div>
        <p className="text-sm text-muted">Tocá un día para ver horarios y dónde se duerme.</p>
      </section>

      <div className="px-2 lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-6 lg:px-4">
        <div>
          <div className="sticky top-12 z-10 grid grid-cols-7 bg-bg py-1 text-center text-[10px] font-bold tracking-wider text-muted">
            {DOW.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="space-y-1.5">
            {Array.from({ length: cal.weeks }, (_, w) => (
              <Fragment key={w}>
                <Week w={w} cal={cal} rowH={rowH} solo={solo} members={members} total={total} sel={picked} today={today} alerts={alerts} onPick={pick} />
                {selWeek === w && (
                  <div id="detalle-dia" className="scroll-mb-4 scroll-mt-24 pb-1 lg:hidden">
                    {detail}
                  </div>
                )}
              </Fragment>
            ))}
          </div>
          <Legend cal={cal} solo={solo} />
        </div>

        <aside className="mt-5 space-y-4 lg:sticky lg:top-14 lg:mt-0 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto lg:pb-4">
          {detail && <div className="hidden lg:block">{detail}</div>}
          <Stays cal={cal} members={members} total={total} solo={solo} onPick={setSel} />
          {journey.pending.length > 0 && (
            <section className="rounded-3xl border border-line p-4">
              <h2 className="font-display text-lg font-bold">Lo que falta confirmar</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
                {journey.pending.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

type WeekProps = {
  w: number;
  cal: Calendar;
  rowH: number;
  solo: boolean;
  members: string[];
  total: number;
  sel: string | null;
  today: string;
  alerts: Set<string>;
  onPick: (date: string) => void;
};

function Week({ w, cal, rowH, solo, members, total, sel, today, alerts, onPick }: WeekProps) {
  const d0 = w * 7;
  const bars = cal.bars.filter((b) => b.end > d0 && b.start < d0 + 7);
  const legs = cal.legs.filter((l) => l.end >= d0 && l.start < d0 + 7);
  // Las filas se compactan por semana: solo ocupan lugar las que tienen algo.
  const lanes = [...new Set([...bars.map((b) => b.lane), ...legs.map((l) => l.lane)])].sort((a, b) => a - b);
  const row = (lane: number) => lanes.indexOf(lane);
  const top = (r: number) => HEAD + r * (rowH + GAP);
  const height = HEAD + Math.max(1, lanes.length) * (rowH + GAP) + 3;
  const clamp = (p: number) => Math.min(Math.max(p, d0), d0 + 7);
  const pct = (p: number) => `${((clamp(p) - d0) / 7) * 100}%`;
  const span = (a: number, b: number) => `${((clamp(b) - clamp(a)) / 7) * 100}%`;

  return (
    <div id={`semana-${w}`} className="relative overflow-hidden rounded-xl border border-line bg-surface" style={{ height }}>
      <div className="absolute inset-0 grid grid-cols-7">
        {Array.from({ length: 7 }, (_, i) => {
          const date = addDays(cal.first, d0 + i);
          const day = Number(date.slice(8));
          const out = date < cal.from || date > cal.to;
          const on = sel === date;
          return (
            <button
              key={date}
              type="button"
              disabled={out}
              onClick={() => onPick(date)}
              aria-label={longDate(date)}
              aria-pressed={on}
              className={cx("relative flex items-start border-l border-line/70 pl-0.5 pt-[3px] text-left first:border-l-0", on && "bg-white/10 ring-2 ring-inset ring-white/80", out && "opacity-30")}
            >
              <span
                className={cx(
                  "whitespace-nowrap rounded-full px-1 text-[11px] font-semibold leading-[18px] tabular-nums",
                  on ? "bg-white text-black" : today === date ? "bg-accent text-white" : "text-white/80",
                )}
              >
                {day}
                {(date === cal.first || day === 1) && <span className="ml-0.5 font-medium">{monthShort(date)}</span>}
              </span>
              {alerts.has(date) && <span className="absolute right-1 top-[9px] h-1.5 w-1.5 rounded-full bg-must" title="Falta cargar un dato" />}
            </button>
          );
        })}
      </div>

      <div className="pointer-events-none absolute inset-0">
        {bars.map((b) => {
          const st = placeStyle(b.place);
          const starts = b.start >= d0;
          const ends = b.end <= d0 + 7;
          return (
            <div key={b.id} className="@container absolute" style={{ left: pct(b.start), width: span(b.start, b.end), minWidth: 5, top: top(row(b.lane)), height: rowH }}>
              <div
                className={cx(
                  "flex h-full items-center overflow-hidden whitespace-nowrap pl-1.5 text-[11px] font-bold leading-none",
                  starts && "ml-px rounded-l-md",
                  ends && "mr-px rounded-r-md",
                  b.pending && "border border-dashed",
                )}
                style={
                  b.pending
                    ? { color: "#fff", borderColor: st.color, background: `repeating-linear-gradient(135deg, ${st.color}66 0 5px, ${st.color}26 5px 10px)` }
                    : { color: st.ink, background: st.color }
                }
              >
                <BarLabel b={b} solo={solo} members={members} total={total} first={starts} />
              </div>
            </div>
          );
        })}

        {legs.map(({ leg, start, end, lane, approx, links }) => {
          const r = row(lane);
          const cy = top(r) + rowH / 2;
          const mid = (start + end) / 2;
          return (
            <Fragment key={leg.id}>
              <span
                className={cx("absolute", approx ? "border-t-2 border-dashed border-white/70" : "h-0.5 bg-white/80")}
                style={{ left: pct(start), width: span(start, end), top: cy - 1 }}
              />
              {links.map((l, i) => {
                const rr = row(l.lane);
                if (rr < 0 || l.x < d0 || l.x > d0 + 7) return null;
                const [y1, y2] = rr < r ? [top(rr) + rowH, cy] : [cy, top(rr)];
                return <span key={i} className="absolute w-0.5 -translate-x-1/2 bg-white/80" style={{ left: pct(l.x), top: y1, height: y2 - y1 }} />;
              })}
              {leg.from === HOME && start >= d0 && (
                <span className="absolute -translate-x-full -translate-y-1/2 pr-0.5 text-[10px] leading-none" style={{ left: pct(start), top: cy }}>
                  🏠
                </span>
              )}
              {leg.to === HOME && end <= d0 + 7 && (
                <span className="absolute -translate-y-1/2 pl-0.5 text-[10px] leading-none" style={{ left: pct(end), top: cy }}>
                  🏠
                </span>
              )}
              {mid >= d0 && mid < d0 + 7 && (
                <span
                  className={cx(
                    "absolute z-10 flex h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border bg-bg text-[10px] leading-none shadow sm:h-5 sm:w-5 sm:text-[11px]",
                    approx ? "border-dashed border-must" : "border-white/50",
                  )}
                  style={{ left: pct(mid), top: cy }}
                >
                  {leg.mode ? LEG_ICON[leg.mode] : "?"}
                </span>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

// Se muestra solo si la barra mide al menos "min" px (y menos que "max"): cada barra enseña lo que le entra.
function Fit({ min, max, shrink, children }: { min: number; max?: number; shrink?: boolean; children: React.ReactNode }) {
  const tests = [`(100cqw - ${min}px) * 9999`];
  if (max) tests.push(`(${max}px - 100cqw) * 9999`);
  return (
    <span className={cx("overflow-hidden whitespace-nowrap", shrink ? "min-w-0 shrink text-ellipsis" : "shrink-0")} style={{ maxWidth: `clamp(0px, min(${tests.join(", ")}), 60rem)` }}>
      {children}
    </span>
  );
}

const textW = (s: string, ch = 6.6) => Math.ceil(s.length * ch);
const stackW = (n: number) => 14 + (n - 1) * 9;

function Minis({ names, members }: { names: string[]; members: string[] }) {
  return (
    <span className="flex -space-x-[5px] pr-1">
      {names.map((n) => (
        <span key={n} title={n} className="relative flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-white ring-1 ring-black/40" style={{ background: memberColor(n, members) }}>
          {n.slice(0, 1)}
          <Face name={n} />
        </span>
      ))}
    </span>
  );
}

function BarLabel({ b, solo, members, total, first }: { b: CalBar; solo: boolean; members: string[]; total: number; first: boolean }) {
  const st = placeStyle(b.place);
  const PAD = 10;
  const part = !solo && b.who.length < total; // no están todos: hay que decir quiénes
  const few = part && b.who.length <= 2;
  const many = part && !few;
  const name = b.pending ? `⚠ ${b.place}` : b.place;
  const people = joinEs(b.who);
  const extra = !first ? "" : b.pending ? "falta alojamiento" : b.nights ? nightsLabel(b.nights) : "";

  const lead = few ? stackW(b.who.length) + 4 : 0;
  const needCode = PAD + lead + textW(st.code, 7.6);
  const needName = PAD + lead + textW(name);
  const needFull = few ? PAD + textW(`${people} · ${name}`) : needName;
  const needPill = needName + 22;
  const needExtra = (few ? needFull : many ? needPill : needName) + textW(`· ${extra}`) + 6;
  const needStack = needExtra + stackW(b.who.length) - 14;
  const lodging = first ? b.stay?.lodging?.name : undefined;
  const needLodging = (many ? needStack : needExtra) + 90;

  return (
    <>
      {few && (
        <Fit min={PAD + stackW(b.who.length) - 4} max={needFull}>
          <Minis names={b.who} members={members} />
        </Fit>
      )}
      {few && <Fit min={needFull}>{people} ·&nbsp;</Fit>}
      <Fit min={needCode} max={needName}>
        {st.code}
      </Fit>
      <Fit min={needName}>{name}</Fit>
      {many && (
        <Fit min={needPill} max={needStack}>
          <span className="ml-1 inline-block rounded-full bg-black/30 px-1.5 py-0.5 text-[10px] text-white">{b.who.length}</span>
        </Fit>
      )}
      {many && (
        <Fit min={needStack}>
          <span className="ml-1.5 inline-flex">
            <Minis names={b.who} members={members} />
          </span>
        </Fit>
      )}
      {extra && (
        <Fit min={needExtra}>
          <span className="pl-1 font-medium opacity-85">· {extra}</span>
        </Fit>
      )}
      {lodging && (
        <Fit min={needLodging} shrink>
          <span className="pl-1 pr-1.5 font-medium opacity-85">· {lodging}</span>
        </Fit>
      )}
    </>
  );
}

type DetailProps = {
  date: string;
  groups: DayGroup[];
  total: number;
  members: string[];
  solo: boolean;
  first: boolean;
  last: boolean;
  onClose: () => void;
  onStep: (n: number) => void;
};

function DayDetail({ date, groups, total, members, solo, first, last, onClose, onStep }: DetailProps) {
  const nav = "flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-lg disabled:opacity-30";
  return (
    <section className="overflow-hidden rounded-3xl border border-white/30 bg-surface-2">
      <header className="flex items-center gap-1.5 border-b border-line py-2 pl-4 pr-2">
        <h2 className="min-w-0 flex-1 font-display text-xl font-extrabold">{longDate(date)}</h2>
        <button type="button" className={nav} onClick={() => onStep(-1)} disabled={first} aria-label="Día anterior">
          ‹
        </button>
        <button type="button" className={nav} onClick={() => onStep(1)} disabled={last} aria-label="Día siguiente">
          ›
        </button>
        <button type="button" className={cx(nav, "text-sm")} onClick={onClose} aria-label="Cerrar">
          ✕
        </button>
      </header>
      {groups.map((g) => {
        // Con quién más comparten algo, además de los de este grupo.
        const withLabel: WithLabel = (group, outsider) => {
          const others = group.filter((m) => !g.who.includes(m));
          if (!others.length) return outsider ? `con ${outsider}` : "";
          return group.length === total ? `los ${total} juntos` : `con ${joinEs(others)}`;
        };
        return (
          <div key={g.who.join()} className="border-t border-line p-4 first:border-t-0">
            {!solo && (
              <div className="mb-3 flex items-center gap-2 text-sm font-bold">
                <AvatarStack names={g.who} members={members} />
                <span className="min-w-0">{g.who.length === total ? `Los ${total} juntos` : joinEs(g.who)}</span>
              </div>
            )}
            {g.events.length > 0 && (
              <ol className="space-y-3">
                {g.events.map((e, i) => (
                  <EventRow key={i} e={e} withLabel={withLabel} />
                ))}
              </ol>
            )}
            {g.night && (
              <div className={cx(g.events.length > 0 && "mt-3 border-t border-line pt-3")}>
                <NightRow night={g.night} withLabel={withLabel} quiet={!g.events.length} />
              </div>
            )}
            {!g.events.length && g.night?.kind === "alojamiento" && <p className="mt-1 text-sm text-muted">Sin traslados ni cambios de alojamiento.</p>}
          </div>
        );
      })}
    </section>
  );
}

function Legend({ cal, solo }: { cal: Calendar; solo: boolean }) {
  const modes = (["avion", "bus", "tren"] as const).filter((m) => cal.legs.some((l) => l.leg.mode === m));
  const names = { avion: "vuelo", bus: "bus", tren: "tren" };
  const hatched = "repeating-linear-gradient(135deg, #a39cb1aa 0 3px, #a39cb133 3px 6px)";
  return (
    <div className="mt-3 space-y-2 px-1 text-xs text-muted">
      <div className="flex flex-wrap gap-x-3 gap-y-1.5">
        {cal.places.map((p) => (
          <span key={p} className="flex items-center gap-1">
            <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: placeStyle(p).color }} /> {p}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1.5">
        {modes.map((m) => (
          <span key={m}>
            {LEG_ICON[m]} {names[m]}
          </span>
        ))}
        {cal.legs.some((l) => l.approx) && (
          <span className="flex items-center gap-1">
            <i className="h-3 w-3 rounded-full border border-dashed border-must" /> hora a confirmar
          </span>
        )}
        {cal.bars.some((b) => b.pending) && (
          <span className="flex items-center gap-1">
            <i className="h-2.5 w-4 rounded-[3px] border border-dashed border-muted" style={{ background: hatched }} /> falta el alojamiento
          </span>
        )}
        <span className="flex items-center gap-1">
          <i className="h-1.5 w-1.5 rounded-full bg-must" /> falta un dato
        </span>
        {!solo && (
          <span className="flex items-center gap-1">
            <i className="rounded-full bg-white/15 px-1.5 text-[10px] font-bold not-italic text-white">5</i> cuántos van
          </span>
        )}
      </div>
    </div>
  );
}

function Stays({ cal, members, total, solo, onPick }: { cal: Calendar; members: string[]; total: number; solo: boolean; onPick: (date: string) => void }) {
  const stays = cal.bars.filter((b) => b.nights > 0).sort((a, b) => a.start - b.start || b.who.length - a.who.length);
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-surface">
      <h2 className="px-4 pt-4 font-display text-lg font-bold">Dónde se duerme</h2>
      <ul className="mt-1 divide-y divide-line">
        {stays.map((b) => {
          const st = placeStyle(b.place);
          const from = b.stay?.in.date ?? addDays(cal.first, Math.floor(b.start));
          const to = b.stay?.out.date ?? addDays(cal.first, Math.floor(b.end - 0.001));
          const times = [b.stay?.in.time && `Check-in ${b.stay.in.time}`, b.stay?.out.time && `Check-out ${b.stay.out.time}`].filter(Boolean).join(" · ");
          return (
            <li key={b.id}>
              <button type="button" onClick={() => onPick(from)} className="flex w-full gap-3 px-4 py-3 text-left">
                <i
                  className={cx("mt-1 h-3.5 w-3.5 shrink-0 rounded-[4px]", b.pending && "border border-dashed")}
                  style={b.pending ? { borderColor: st.color, background: `repeating-linear-gradient(135deg, ${st.color}88 0 3px, ${st.color}33 3px 6px)` } : { background: st.color }}
                />
                <div className="min-w-0 flex-1 text-sm">
                  <div>
                    <b className="text-base">{b.place}</b>{" "}
                    <span className="text-muted">
                      {shortDate(from)} → {shortDate(to)} · {nightsLabel(b.nights)}
                    </span>
                  </div>
                  {b.pending && <div className="text-must">⚠️ Falta cargar el alojamiento</div>}
                  {b.stay?.lodging && (
                    <div>
                      {b.stay.lodging.name}
                      {b.stay.lodging.address && <span className="text-muted"> · {b.stay.lodging.address}</span>}
                    </div>
                  )}
                  {times && <div className="text-muted">{times}</div>}
                  {!solo && b.who.length < total && (
                    <div className="mt-1 flex items-center gap-2 text-muted">
                      <AvatarStack names={b.who} members={members} />
                      <span className="min-w-0">
                        {joinEs(b.who)}
                        {b.stay?.with ? ` (con ${b.stay.with})` : ""}
                      </span>
                    </div>
                  )}
                  {solo && b.stay?.with && <div className="text-muted">Con {b.stay.with}</div>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
