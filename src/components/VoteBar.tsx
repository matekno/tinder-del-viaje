import type { CardResult } from "@/lib/types";
import { VOTES, cx } from "@/lib/ui";

// Barra apilada: imperdible, sí, me da igual y no (sin decir quién votó qué)
export function VoteBar({ r, members, big }: { r: CardResult; members: number; big?: boolean }) {
  const parts = [
    { key: "imperdible", n: r.counts.imperdible, color: VOTES.imperdible.color, label: "⭐" },
    { key: "si", n: r.counts.si, color: VOTES.si.color, label: "♥" },
    { key: "igual", n: r.counts.igual, color: VOTES.igual.color, label: "😐" },
    { key: "no", n: r.counts.no, color: VOTES.no.color, label: "✕" },
  ];
  return (
    <div>
      <div className={cx("flex w-full overflow-hidden rounded-full bg-white/10", big ? "h-9" : "h-3")}>
        {parts.map((p) =>
          p.n ? <div key={p.key} style={{ width: `${(p.n / members) * 100}%`, background: p.color }} className="h-full" /> : null,
        )}
      </div>
      <div className={cx("mt-1.5 flex gap-3 font-semibold tabular-nums", big ? "text-[30px] gap-6" : "text-xs")}>
        {parts.map((p) => (
          <span key={p.key} style={{ color: p.color }} className={p.n ? "" : "opacity-40"}>
            {p.label} {p.n}
          </span>
        ))}
      </div>
    </div>
  );
}
