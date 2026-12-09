// Las filas con las que se cuenta un día del viaje: traslados, check-in, check-out y dónde se duerme.
import { VEHICLE, type DayEvent, type Leg, type Night, type Stay } from "@/lib/journey";
import { cx } from "@/lib/ui";

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const WEEKDAYS_LONG = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MONTHS_LONG = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

export function shortDate(date: string) {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}
export const monthShort = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1];
export const dayLabel = (date: string) => `${WEEKDAYS[weekday(date)]} ${shortDate(date)}`;
export function longDate(date: string) {
  const [, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS_LONG[weekday(date)]} ${d} de ${MONTHS_LONG[m - 1]}`;
}

export const LEG_ICON = { avion: "✈️", bus: "🚌", tren: "🚆" };
const LEG_NAME = { avion: "Vuelo", bus: "Bus", tren: "Tren" };

// Con quién comparten una estadía o un traslado, dicho desde el que mira ("con Romi", "los 7 juntos"). Vacío si no hay nada que aclarar.
export type WithLabel = (group: string[], outsider?: string) => string;

function Row({ time, icon, title, children, tone }: { time?: string | null; icon: string; title: string; children?: React.ReactNode; tone?: "muted" }) {
  return (
    <li className="flex gap-3">
      <span className="w-11 shrink-0 pt-0.5 text-right text-sm tabular-nums text-muted">{time ?? ""}</span>
      <div className="min-w-0 flex-1">
        <div className={cx("font-semibold", tone === "muted" && "text-white/70")}>
          {icon} {title}
        </div>
        {children && <div className="mt-0.5 text-sm text-muted">{children}</div>}
      </div>
    </li>
  );
}

const Unverified = () => <span className="ml-1 rounded-full bg-white/10 px-2 py-0.5 text-xs">sin comprobante</span>;

export function EventRow({ e, withLabel }: { e: DayEvent; withLabel: WithLabel }) {
  if (e.kind === "falta") return <li className="rounded-2xl bg-must/15 px-3 py-2 text-sm text-must">⚠️ {e.text}</li>;
  if (e.kind === "espera")
    return (
      <li className="flex gap-3 text-sm text-muted">
        <span className="w-11 shrink-0" />
        <span>⏳ {e.text}</span>
      </li>
    );
  if ("leg" in e) {
    const l: Leg = e.leg;
    if (e.kind === "llega")
      return (
        <Row time={e.time ?? "?"} icon="📍" title={`Llegada a ${l.to}`} tone="muted">
          {l.arrive.place}
        </Row>
      );
    return (
      <Row time={e.time ?? "?"} icon={l.mode ? LEG_ICON[l.mode] : "🧭"} title={`${l.mode ? LEG_NAME[l.mode] : "Viaje"} a ${l.to}`}>
        {[l.depart.place ?? `Sale de ${l.from}`, l.carrier, withLabel(l.who)].filter(Boolean).join(" · ")}
        {!e.time && " · hora a confirmar"}
        {l.source === "cronograma" && <Unverified />}
        {l.note && <div>{l.note}</div>}
      </Row>
    );
  }
  const s: Stay = e.stay;
  if (e.kind === "entrada")
    return (
      <Row time={e.time} icon="🔑" title="Check-in">
        Desde las {e.time} · {s.lodging?.name ?? s.place}
        {s.lodging?.address && <div>{s.lodging.address}</div>}
      </Row>
    );
  return (
    <Row time={e.early ? null : e.time} icon="🧳" title={e.early ? "Check-out antes de salir" : "Check-out"}>
      {e.early ? `El límite es a las ${e.time}` : `Hasta las ${e.time}`} · {s.lodging?.name ?? s.place}
    </Row>
  );
}

export function NightRow({ night, withLabel, quiet }: { night: Night; withLabel: WithLabel; quiet?: boolean }) {
  if (night.kind === "falta")
    return (
      <p className={cx("rounded-2xl bg-must/15 px-3 py-2 text-sm text-must", quiet && "mt-2")}>
        ⚠️ Falta cargar dónde duerme{night.place ? ` (queda en ${night.place})` : ""}.
      </p>
    );
  if (night.kind === "viaje")
    return (
      <p className="text-sm">
        🌙 <b>Noche en {night.leg.mode ? VEHICLE[night.leg.mode] : "viaje"}</b> <span className="text-muted">a {night.leg.to}</span>
      </p>
    );
  const s = night.stay;
  const label = withLabel(s.who, s.with);
  return (
    <div className={cx("text-sm", quiet && "mt-1")}>
      <div>
        {quiet ? "📍" : "🛏️"} <b>{quiet ? s.place : `Noche en ${s.place}`}</b> {label && <span className="text-muted">· {label}</span>}
        {s.source === "cronograma" && <Unverified />}
      </div>
      {s.lodging && (
        <div className="mt-0.5 text-muted">
          {s.lodging.name}
          {s.lodging.address ? ` · ${s.lodging.address}` : ""}
        </div>
      )}
    </div>
  );
}
