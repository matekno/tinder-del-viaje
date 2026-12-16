import type { Card, CardResult, Category, City, Results, Trip, VoteValue } from "./types";

type VoteRow = { member: string; card_id: string; value: VoteValue; variant: string | null };

const LIKE: VoteValue[] = ["si", "imperdible"];

// La variante que más eligieron los que le dieron like; si nadie eligió, la más completa (la última).
export function topVariant(card: Card, votes: { value: VoteValue; variant: string | null }[]) {
  if (!card.variants?.length) return null;
  // Quien le dio like sin elegir opción (por ejemplo, si la carta las sumó después) cuenta para la más completa (la última).
  const full = card.variants[card.variants.length - 1].id;
  const counts = new Map<string, number>();
  for (const v of votes) if (LIKE.includes(v.value)) counts.set(v.variant ?? full, (counts.get(v.variant ?? full) || 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const variant of card.variants) {
    const n = counts.get(variant.id) || 0;
    if (n > bestN || (n === bestN && n > 0)) {
      best = variant.id;
      bestN = n;
    }
  }
  return best ?? card.variants[card.variants.length - 1].id;
}

export function effective(card: Card, variantId: string | null) {
  const v = card.variants?.find((x) => x.id === variantId);
  return { price: v?.price ?? card.price, duration: v?.duration ?? card.duration, label: v?.label ?? null };
}

function categorize(likes: number, musts: number, members: number, minLikes: number): Category {
  if (likes === members) return "total";
  if (likes >= minLikes) return "match";
  if (likes >= 2) return "subgrupo";
  if (musts > 0) return "capricho";
  return "descartada";
}

function cosine(a: number[], b: number[]) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return null;
  return dot / Math.sqrt(na * nb);
}

export function computeResults(trip: Trip, city: City, cards: Card[], votes: VoteRow[]): Results {
  const values = trip.settings.vote_values;
  const members = city.voters ?? trip.members;
  const byCard = new Map<string, VoteRow[]>();
  for (const v of votes) {
    if (!byCard.has(v.card_id)) byCard.set(v.card_id, []);
    byCard.get(v.card_id)!.push(v);
  }

  const results: CardResult[] = cards.map((card) => {
    const list = byCard.get(card.id) || [];
    const counts: Record<VoteValue, number> = { no: 0, igual: 0, si: 0, imperdible: 0 };
    for (const v of list) counts[v.value]++;
    const likers = members.filter((m) => list.some((v) => v.member === m && LIKE.includes(v.value)));
    const musts = members.filter((m) => list.some((v) => v.member === m && v.value === "imperdible"));
    const against = members.filter((m) => list.some((v) => v.member === m && v.value === "no"));
    const likes = counts.si + counts.imperdible;
    const score = list.reduce((s, v) => s + values[v.value], 0);
    const variants = (card.variants || []).map((variant) => {
      const names = members.filter((m) => list.some((v) => v.member === m && LIKE.includes(v.value) && v.variant === variant.id));
      return { id: variant.id, label: variant.label, count: names.length, names };
    });
    return {
      card,
      counts,
      likes,
      score,
      musts,
      likers,
      against,
      noVotes: members.length - list.length,
      variants,
      topVariant: topVariant(card, list),
      category: categorize(likes, musts.length, members.length, trip.settings.match_min_likes),
    };
  });

  const byScore = (a: CardResult, b: CardResult) =>
    b.score - a.score || b.musts.length - a.musts.length || b.likes - a.likes || a.card.name.localeCompare(b.card.name);

  const matches = results.filter((r) => r.category === "total" || r.category === "match").sort(byScore);
  const subgrupos = results.filter((r) => r.category === "subgrupo").sort(byScore);
  const caprichos = results.filter((r) => r.category === "capricho").sort(byScore);
  const cementerio = results.filter((r) => r.category === "descartada").sort((a, b) => a.score - b.score);

  let cost = 0;
  let matchMinutes = 0;
  for (const r of matches) {
    const e = effective(r.card, r.topVariant);
    cost += e.price.amount ?? 0;
    matchMinutes += e.duration.minutes;
  }
  const availableHours = city.days.reduce((s, d) => s + d.hours, 0);

  // Afinidad: similitud coseno entre los vectores de votos (sin voto = 0)
  const vectors = Object.fromEntries(
    members.map((m) => [
      m,
      cards.map((c) => {
        const v = (byCard.get(c.id) || []).find((x) => x.member === m);
        return v ? values[v.value] : 0;
      }),
    ]),
  );
  const pairs: { a: string; b: string; sim: number }[] = [];
  for (let i = 0; i < members.length; i++)
    for (let j = i + 1; j < members.length; j++) {
      const sim = cosine(vectors[members[i]], vectors[members[j]]);
      if (sim !== null) pairs.push({ a: members[i], b: members[j], sim });
    }
  pairs.sort((x, y) => y.sim - x.sim);

  const nonMatches = matches.filter((r) => r.card.hidden?.ari_rating === "no");
  const sisDescartadas = cementerio.filter((r) => r.card.hidden?.ari_rating === "si");
  const claude = matches
    .slice(0, 3)
    .filter((r) => r.card.hidden?.claude_take)
    .map((r) => ({ name: r.card.name, verdict: r.card.hidden!.claude_take!.verdict, note: r.card.hidden!.claude_take!.note }));

  const totalVotes = votes.length;
  const likeVotes = votes.filter((v) => LIKE.includes(v.value)).length;

  return {
    city: city.id,
    cityName: city.name,
    currency: city.currency,
    totalVotes,
    likePct: totalVotes ? Math.round((likeVotes / totalVotes) * 100) : 0,
    cards: results,
    matches,
    ranking: matches.slice(0, 15),
    subgrupos,
    caprichos,
    cementerio,
    numbers: { cost, matchMinutes, availableHours, matches: matches.length },
    affinity: { pairs, best: pairs[0] ?? null, worst: pairs.length > 1 ? pairs[pairs.length - 1] : null },
    ari: { nonMatches, sisDescartadas, claude },
  };
}
