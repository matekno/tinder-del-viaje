"use client";

import type { Card, CityId } from "@/lib/types";
import { DURATION_LABEL, badges, cx, daysEs, hoursLines, minutesLabel, zoneName } from "@/lib/ui";
import { Photo } from "./Photo";

type Zones = Record<CityId, Record<string, string>>;

export function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium backdrop-blur", className)}>
      {children}
    </span>
  );
}

export function CardFront({ card, zones }: { card: Card; zones: Zones }) {
  const variants = card.variants?.length ?? 0;
  const hasPhoto = !!card.image.url || (card.image.gallery?.length ?? 0) >= 3;
  return (
    <div className="relative h-full w-full overflow-hidden rounded-3xl bg-surface shadow-2xl">
      <Photo card={card} className="absolute inset-0 h-full w-full" emojiTop emojiSize="text-[7rem]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-transparent to-65%" />
      {variants > 0 && (
        <div className="absolute right-3 top-3 rounded-full bg-accent px-3 py-1 text-xs font-bold text-white shadow-lg">
          {variants} opciones
        </div>
      )}
      {card.custom && (
        <div className="absolute left-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs font-bold text-white shadow-lg backdrop-blur">
          ✨ La sumó el grupo
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 p-5">
        {hasPhoto && <div className="mb-1 text-3xl">{card.emoji}</div>}
        <h2 className="font-display text-[1.9rem] font-extrabold leading-[1.05] tracking-tight">{card.name}</h2>
        <p className="mt-1.5 text-[15px] leading-snug text-white/85">{card.tagline}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Chip>💷 {card.price.label}</Chip>
          <Chip>⏱ {DURATION_LABEL[card.duration.class]}</Chip>
          <Chip>📍 {zoneName(zones, card)}</Chip>
        </div>
        {badges(card).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {badges(card).map((b) => (
              <span key={b} className="rounded-md bg-black/50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/90">
                {b}
              </span>
            ))}
          </div>
        )}
        <p className="mt-3 text-center text-[11px] text-white/50">Tocá la carta para ver el detalle</p>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-widest text-muted">{title}</h3>
      {children}
    </section>
  );
}

export function CardBack({ card, zones }: { card: Card; zones: Zones }) {
  const hours = hoursLines(card.hours);
  return (
    <div className="h-full w-full overflow-y-auto overscroll-contain rounded-3xl border border-line bg-surface p-5 pb-10 text-[15px] leading-relaxed">
      <div className="flex items-start gap-3">
        <span className="text-4xl">{card.emoji}</span>
        <div>
          <h2 className="font-display text-2xl font-extrabold leading-tight">{card.name}</h2>
          <p className="text-sm text-muted">{zoneName(zones, card)}</p>
        </div>
      </div>
      <p className="mt-4 text-white/90">{card.description}</p>

      {card.variants && card.variants.length > 0 && (
        <Section title="Opciones">
          <ul className="space-y-2">
            {card.variants.map((v) => (
              <li key={v.id} className="rounded-xl bg-surface-2 p-3">
                <div className="font-semibold">{v.label}</div>
                <div className="text-sm text-muted">
                  {v.price.label} · {minutesLabel(v.duration.minutes)}
                </div>
                {v.note && <div className="mt-1 text-sm text-white/75">{v.note}</div>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {card.stops.length > 0 && (
        <Section title="Paradas">
          <ol className="space-y-1">
            {card.stops.map((s, i) => (
              <li key={s.name} className="flex gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold">{i + 1}</span>
                <span>{s.name}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {card.warnings.length > 0 && (
        <Section title="Ojo">
          <ul className="space-y-1.5">
            {card.warnings.map((w) => (
              <li key={w} className="rounded-lg border border-must/30 bg-must/10 px-3 py-2 text-sm text-must">
                ⚠️ {w}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(hours.length > 0 || card.closed_days.length > 0 || card.only_days.length > 0 || card.slots.length > 0) && (
        <Section title="Horarios">
          <ul className="space-y-0.5 text-sm text-white/85">
            {hours.map((h) => (
              <li key={h}>{h}</li>
            ))}
            {card.slots.map((s) => (
              <li key={s.start + s.days.join()}>
                Los {daysEs(s.days)} a las {s.start}
              </li>
            ))}
            {card.closed_days.length > 0 && <li className="text-no">Cierra los {daysEs(card.closed_days)}</li>}
            {card.only_days.length > 0 && <li className="text-must">Solo los {daysEs(card.only_days)}</li>}
          </ul>
        </Section>
      )}

      {card.booking && (card.booking.note || card.booking.hint) && (
        <Section title={card.booking.required ? "Hay que reservar" : "Reserva"}>
          {card.booking.note && <p className="text-sm">{card.booking.note}</p>}
          {card.booking.hint && <p className="mt-1 text-sm text-muted">{card.booking.hint}</p>}
        </Section>
      )}

      {card.travel_note && (
        <Section title="Cómo se llega">
          <p className="text-sm">{card.travel_note}</p>
        </Section>
      )}

      <Section title="Datos">
        <p className="text-sm text-white/85">
          {card.price.label} · {minutesLabel(card.duration.minutes)}
        </p>
        <p className="mt-1 text-xs text-muted">
          {card.custom
            ? "La agregó alguien del grupo desde la app: precio y duración aproximados."
            : card.checked
              ? "Precio y días verificados en diciembre de 2026."
              : "Precio y horarios aproximados."}
        </p>
      </Section>

      {card.link && (
        <a
          href={card.link}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="mt-5 inline-flex rounded-full bg-white/10 px-4 py-2 text-sm font-semibold"
        >
          Web oficial ↗
        </a>
      )}
      <p className="mt-6 text-center text-xs text-muted">Tocá para dar vuelta</p>
    </div>
  );
}
