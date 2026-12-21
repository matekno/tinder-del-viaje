// Lo que comparten la vista de cada uno y la del grupo: el estado de un papel, sus links y los totales.
import type { Item, PaperFile, Stat } from "@/lib/papeles";
import { shortDate } from "@/lib/papeles";
import { cx, joinEs } from "@/lib/ui";

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export type Status = "ok" | "parte" | "falta" | "no";

export function Dot({ status, label }: { status: Status; label?: string }) {
  const look = { ok: "bg-si text-black", parte: "bg-must/30 text-must", falta: "bg-must text-black", no: "bg-white/10 text-muted" }[status];
  const sign = { ok: "✓", parte: "½", falta: "!", no: "–" }[status];
  const text = { ok: "Está en Drive", parte: "Falta una parte", falta: "Falta", no: "No hace falta" }[status];
  return (
    <span className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black", look)} role="img" aria-label={label ?? text}>
      {sign}
    </span>
  );
}

export function Title({ it }: { it: Item }) {
  return (
    <div className="font-semibold">
      {it.icon} {it.title}
      {it.unverified && <span className="ml-1.5 rounded-full bg-white/10 px-2 py-0.5 text-xs font-normal">sin comprobante</span>}
    </div>
  );
}

export function Ext({ href, children, tone = "file" }: { href: string; children: React.ReactNode; tone?: "file" | "upload" | "buy" }) {
  const look = {
    file: "bg-white/10",
    upload: "border border-must/60 text-must",
    buy: "border border-sky-300/50 text-sky-300",
  }[tone];
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cx("inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold", look)}>
      {children} ↗
    </a>
  );
}

// Los archivos de un papel. En la vista del grupo, varios con la misma etiqueta van juntos y cada uno dice de quién es
// ("Pasaje: Rapo · Romi · …", "Reserva de Iberia: Ari, Colton, Mati y Uri · Romi · Rapo"). Uno solo dice a quiénes cubre,
// salvo que cubra a todos.
export function Files({ files, everyone }: { files: PaperFile[]; everyone?: string[] }) {
  if (!files.length) return null;
  const labels = [...new Set(files.map((f) => f.label))];
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {labels.map((label) => {
        // En el orden del grupo (everyone viene ordenado), no en el del mapa de Drive.
        const rank = (f: PaperFile) => (everyone ? Math.min(...f.who.map((m) => everyone.indexOf(m)).filter((i) => i >= 0), 99) : 0);
        const group = files.filter((f) => f.label === label).sort((a, b) => rank(a) - rank(b));
        if (everyone && group.length > 1)
          return (
            <span key={label} className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm text-muted">{label}:</span>
              {group.map((f) => (
                <Ext key={f.id} href={f.url}>
                  {everyone.every((m) => f.who.includes(m)) ? "todos" : joinEs(f.who)}
                </Ext>
              ))}
            </span>
          );
        return group.map((f) => (
          <Ext key={f.id} href={f.url}>
            {label}
            {everyone && !everyone.every((m) => f.who.includes(m)) ? ` · ${joinEs(f.who)}` : ""}
          </Ext>
        ));
      })}
    </div>
  );
}

// Para los permisos de entrada: cuánto falta para el vuelo antes del que hay que tenerlos.
export function Due({ due, today }: { due: string; today: string }) {
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  if (days < 0) return null;
  const close = days <= 10;
  return (
    <div className={cx("mt-1 text-sm", close ? "font-semibold text-must" : "text-muted")}>
      {close ? "⏰ " : ""}
      {days === 0 ? "El vuelo es hoy" : days === 1 ? "Queda 1 día" : `Quedan ${days} días`}: hay que tenerla antes del vuelo del {shortDate(due)}.
    </div>
  );
}

export function Stats({ stats, tone }: { stats: Stat[]; tone: "persona" | "grupo" }) {
  return (
    <div className={cx("mt-3 grid gap-2", stats.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {stats.map((s) => {
        const done = s.have === s.total;
        return (
          <div key={s.id} className="rounded-2xl border border-line bg-surface p-3">
            <div className="text-xs leading-tight text-muted">{s.label}</div>
            <div className={cx("mt-1 font-display text-2xl font-extrabold tabular-nums", done && "text-si")}>
              {s.have}
              <span className="text-base text-muted">/{s.total}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
              <div className="h-full rounded-full bg-si" style={{ width: `${s.total ? (100 * s.have) / s.total : 0}%` }} />
            </div>
            {tone === "grupo" && s.id !== "doc" && <div className="mt-1 text-[11px] leading-tight text-muted">completos</div>}
          </div>
        );
      })}
    </div>
  );
}

export const ACCESS = "Los archivos se suben a Drive, no a la app. Los links abren con tu cuenta de Google si te compartieron la carpeta.";
