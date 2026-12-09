"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { CardBack, CardFront } from "@/components/CardFace";
import { PhoneHeader } from "@/components/PhoneHeader";
import { getJSON, getMyCardTokens, sendJSON, setMyCardToken, useMember } from "@/lib/client";
import { EXTRA_CATEGORIES, EXTRA_DURATIONS, cardFromExtra, parseExtra, type PriceKind } from "@/lib/extra";
import type { Card, CityId, Duration, Trip } from "@/lib/types";
import { CITY_FLAGS, CITY_NAMES, cx, zoneName, canVote } from "@/lib/ui";

type Form = {
  name: string;
  category: string;
  description: string;
  zone: string;
  priceKind: PriceKind | "";
  amount: string;
  duration: Duration["class"] | "";
  link: string;
};

const EMPTY: Form = { name: "", category: "", description: "", zone: "", priceKind: "", amount: "", duration: "", link: "" };

function formFromCard(c: Card): Form {
  return {
    name: c.name,
    category: c.category,
    description: c.description,
    zone: c.zone,
    priceKind: c.price.amount === 0 ? "gratis" : c.price.amount === null ? "nose" : "monto",
    amount: c.price.amount ? String(c.price.amount).replace(".", ",") : "",
    duration: c.duration.class,
    link: c.link ?? "",
  };
}

const input = "w-full rounded-2xl border border-line bg-surface px-4 py-3 text-base outline-none placeholder:text-white/30 focus:border-accent";

function Label({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="mb-2 mt-7 flex items-baseline justify-between gap-3">
      <span className="text-xs font-bold uppercase tracking-widest text-muted">{children}</span>
      {hint && <span className="text-xs text-white/40">{hint}</span>}
    </div>
  );
}

function Choice({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "rounded-2xl border px-3 py-2.5 text-sm font-semibold transition-colors",
        active ? "border-accent bg-accent/15 text-white" : "border-line bg-surface text-white/75",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function AddCard({ trip, city }: { trip: Trip; city: CityId }) {
  const member = useMember();
  const router = useRouter();
  const info = trip.cities.find((c) => c.id === city)!;
  const zones = trip.zones[city];
  const symbol = info.currency === "GBP" ? "£" : "€";
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<Card | null>(null);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [mine, setMine] = useState<Record<string, string>>(() => (typeof window === "undefined" ? {} : getMyCardTokens()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ card: Card; edited: boolean } | null>(null);
  const [back, setBack] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (member === null || (member && !canVote(trip, member, city))) router.replace("/");
  }, [member, router, trip, city]);

  const load = useCallback(
    () =>
      getJSON<{ revealed: boolean; cards: Card[] }>(`/api/cards?city=${city}`)
        .then((d) => {
          setCards(d.cards);
          setRevealed(d.revealed);
        })
        .catch(() => setError("No pude cargar las cartas. Revisá la conexión.")),
    [city],
  );
  useEffect(() => {
    load();
  }, [load]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setError(null);
  };

  const preview = useMemo(
    () =>
      cardFromExtra(
        "vista-previa",
        city,
        info.currency,
        {
          name: form.name.trim() || "Nombre del plan",
          description: form.description.trim() || "Acá va la descripción: qué es y por qué vale la pena.",
          category: form.category || "experiencia",
          zone: form.zone,
          priceKind: form.priceKind || "nose",
          amount: Number(form.amount.replace(",", ".")) || null,
          duration: form.duration || "corta",
          link: form.link.trim(),
        },
        [0, 0],
      ),
    [form, city, info.currency],
  );
  const previewZones = useMemo(() => ({ ...trip.zones, [city]: { ...zones, "": "Zona" } }), [trip.zones, city, zones]);
  const extras = (cards ?? []).filter((c) => c.custom);

  async function submit() {
    if (!member || saving) return;
    const payload = { ...form, member, city };
    const check = parseExtra(payload, zones);
    if (typeof check === "string") return setError(check);
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        const res = await sendJSON<{ card: Card }>("/api/cards", "PUT", { ...payload, id: editing.id, token: mine[editing.id] });
        setDone({ card: res.card, edited: true });
      } else {
        const res = await sendJSON<{ card: Card; token: string }>("/api/cards", "POST", payload);
        setMyCardToken(res.card.id, res.token);
        setMine(getMyCardTokens());
        setDone({ card: res.card, edited: false });
      }
      setForm(EMPTY);
      setEditing(null);
      setBack(false);
      load();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function edit(card: Card) {
    setEditing(card);
    setForm(formFromCard(card));
    setDone(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
  }

  async function remove(card: Card) {
    if (!window.confirm(`¿Sacar "${card.name}"? Si alguien ya la votó, ese voto deja de contar.`)) return;
    try {
      await sendJSON("/api/cards", "DELETE", { id: card.id, token: mine[card.id] });
      setMyCardToken(card.id, null);
      setMine(getMyCardTokens());
      if (editing?.id === card.id) cancelEdit();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const showForm = !done && !revealed;

  return (
    <main className={cx("mx-auto flex min-h-dvh max-w-md flex-col", showForm ? "pb-36" : "pb-12")}>
      <PhoneHeader title={editing ? "Editar carta" : "Agregar una carta"} back="/" member={member} members={trip.members} />
      <div className="px-5">
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${trip.cities.filter((c) => !member || canVote(trip, member, c.id)).length}, 1fr)` }}>
          {trip.cities.filter((c) => !member || canVote(trip, member, c.id)).map((c) => (
            <Link
              key={c.id}
              href={`/agregar/${c.id}`}
              replace
              className={cx("rounded-2xl py-2.5 text-center font-bold", c.id === city ? "bg-accent" : "bg-white/10 text-white/70")}
            >
              {CITY_FLAGS[c.id]} {c.name}
            </Link>
          ))}
        </div>

        {done && (
          <motion.div
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="mt-6 rounded-3xl border border-line bg-surface p-6 text-center"
          >
            <div className="text-6xl">{done.card.emoji}</div>
            <h2 className="mt-3 font-display text-3xl font-extrabold">{done.edited ? "¡Cambios guardados!" : "¡Agregada!"}</h2>
            <p className="mt-2 text-muted">
              {done.edited
                ? `"${done.card.name}" quedó actualizada.`
                : `"${done.card.name}" ya está al final de la pila de todos en ${CITY_NAMES[city]}. Nadie sabe que la agregaste vos.`}
            </p>
            <Link href={`/votar/${city}`} className="mt-6 block w-full rounded-2xl bg-accent py-3 font-bold">
              Seguir votando
            </Link>
            <button type="button" onClick={() => setDone(null)} className="mt-3 w-full rounded-2xl bg-white/10 py-3 font-bold">
              Agregar otra
            </button>
          </motion.div>
        )}

        {revealed && !done && (
          <div className="mt-6 rounded-3xl border border-line bg-surface p-6 text-center">
            <div className="text-5xl">🔓</div>
            <h2 className="mt-3 font-display text-2xl font-extrabold">{CITY_NAMES[city]} ya se reveló</h2>
            <p className="mt-2 text-muted">Ya no se pueden sumar ni cambiar cartas acá.</p>
          </div>
        )}

        {showForm && (
          <>
            {editing ? (
              <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-accent/15 px-4 py-3 text-sm">
                <span>
                  Editando <b>{editing.name}</b>
                </span>
                <button type="button" onClick={cancelEdit} className="font-semibold text-accent">
                  Cancelar
                </button>
              </div>
            ) : (
              <p className="mt-5 text-muted">
                ¿Falta algo que te gustaría hacer? Sumalo: aparece al final de la pila de todos y nadie sabe quién la agregó.
              </p>
            )}

            <Label hint={`${form.name.length}/60`}>Nombre</Label>
            <input
              className={input}
              value={form.name}
              maxLength={60}
              placeholder="Ej: Un pub con música en vivo"
              onChange={(e) => set("name", e.target.value)}
            />

            <Label>¿Qué es?</Label>
            <div className="grid grid-cols-3 gap-2">
              {EXTRA_CATEGORIES.map((c) => (
                <Choice key={c.id} active={form.category === c.id} onClick={() => set("category", c.id)} className="flex flex-col items-center gap-0.5 px-1">
                  <span className="text-xl">{c.emoji}</span>
                  <span className="text-xs">{c.label}</span>
                </Choice>
              ))}
            </div>

            <Label hint={`${form.description.length}/500`}>Descripción</Label>
            <textarea
              className={cx(input, "min-h-28 resize-none leading-snug")}
              value={form.description}
              maxLength={500}
              rows={4}
              placeholder="Contá en dos líneas qué es y por qué vale la pena."
              onChange={(e) => set("description", e.target.value)}
            />

            <Label>Zona</Label>
            <div className="relative">
              <select className={cx(input, "appearance-none pr-10")} value={form.zone} onChange={(e) => set("zone", e.target.value)}>
                <option value="">Elegí la zona…</option>
                {Object.entries(zones).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-white/50">▾</span>
            </div>
            <p className="mt-1.5 text-xs text-white/40">Si no sabés bien, elegí la más cercana. En el mapa aparece en el centro de esa zona.</p>

            <Label>Precio por persona</Label>
            <div className="grid grid-cols-3 gap-2">
              <Choice active={form.priceKind === "gratis"} onClick={() => set("priceKind", "gratis")}>
                Gratis
              </Choice>
              <Choice
                active={form.priceKind === "monto"}
                onClick={() => {
                  set("priceKind", "monto");
                  setTimeout(() => amountRef.current?.focus(), 0);
                }}
              >
                Pago
              </Choice>
              <Choice active={form.priceKind === "nose"} onClick={() => set("priceKind", "nose")}>
                No sé
              </Choice>
            </div>
            {form.priceKind === "monto" && (
              <div className="relative mt-2">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-white/60">{symbol}</span>
                <input
                  ref={amountRef}
                  className={cx(input, "pl-9")}
                  value={form.amount}
                  inputMode="decimal"
                  placeholder="Más o menos cuánto sale"
                  onChange={(e) => set("amount", e.target.value.replace(/[^\d.,]/g, ""))}
                />
              </div>
            )}

            <Label>¿Cuánto dura?</Label>
            <div className="grid grid-cols-2 gap-2">
              {EXTRA_DURATIONS.map((d) => (
                <Choice key={d.id} active={form.duration === d.id} onClick={() => set("duration", d.id)} className="text-left">
                  <div>{d.label}</div>
                  <div className="text-xs font-normal text-white/50">{d.hint}</div>
                </Choice>
              ))}
            </div>

            <Label hint="Opcional">Link</Label>
            <input
              className={input}
              value={form.link}
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="Web oficial o Google Maps"
              onChange={(e) => set("link", e.target.value)}
            />

            <Label hint="Tocala para dar vuelta">Así la van a ver</Label>
            <div role="button" tabIndex={0} onClick={() => setBack((b) => !b)} className="relative h-[460px] w-full cursor-pointer">
              {back ? <CardBack card={preview} zones={previewZones} /> : <CardFront card={preview} zones={previewZones} />}
            </div>
          </>
        )}

        {extras.length > 0 && (
          <section className="mt-10">
            <h2 className="text-xs font-bold uppercase tracking-widest text-muted">
              Agregadas en {CITY_NAMES[city]} ({extras.length})
            </h2>
            <ul className="mt-3 space-y-2">
              {extras.map((c) => (
                <li key={c.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                  <span className="text-2xl">{c.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 font-semibold leading-tight">{c.name}</div>
                    <div className="truncate text-xs text-muted">
                      {zoneName(trip.zones, c)} · {c.price.label}
                    </div>
                  </div>
                  {mine[c.id] && !revealed && (
                    <div className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => edit(c)} className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold">
                        Editar
                      </button>
                      <button type="button" onClick={() => remove(c)} className="rounded-full bg-no/15 px-3 py-1.5 text-xs font-semibold text-no">
                        Sacar
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {extras.some((c) => mine[c.id]) && !revealed && (
              <p className="mt-2 text-xs text-white/40">Las que agregaste vos solo se pueden editar desde este celu.</p>
            )}
          </section>
        )}
      </div>

      {showForm && (
        <div
          className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md bg-gradient-to-t from-bg via-bg to-transparent px-5 pt-8"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 16px)" }}
        >
          {error && <p className="mb-2 rounded-xl bg-no/15 px-3 py-2 text-sm font-semibold text-no">{error}</p>}
          <button
            type="button"
            onClick={submit}
            disabled={saving || !member}
            className="w-full rounded-2xl bg-accent py-4 text-lg font-bold shadow-xl disabled:opacity-50"
          >
            {saving ? "Guardando…" : editing ? "Guardar cambios" : "Agregar a la pila"}
          </button>
        </div>
      )}
    </main>
  );
}
