export type CityId = "londres" | "liverpool" | "paris" | "berlin" | "praga" | "budapest";
export type VoteValue = "no" | "igual" | "si" | "imperdible";
export type DecisionStatus = "va" | "quizas" | "nofue";
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type Price = { amount: number | null; currency: string; label: string };
export type Duration = { minutes: number; class: "rapida" | "corta" | "media" | "dia" };
export type Hours = { default: [string, string] } & Partial<Record<Weekday, [string, string]>>;

export type Variant = {
  id: string;
  label: string;
  price: Price;
  duration: Duration;
  note?: string;
  outdoor?: boolean;
  closed_days?: Weekday[];
  only_days?: Weekday[];
  time_pref?: string;
  covered_by?: string;
  // Horario propio de la opción (null = a cualquier hora, por ejemplo verlo de afuera). Si no está, usa el de la carta.
  hours?: Hours | null;
};

export type Hidden = {
  ari_rating: string | null;
  ari_note: string | null;
  claude_take: { verdict: string; note: string } | null;
};

export type Card = {
  id: string;
  city: CityId;
  name: string;
  emoji: string;
  tagline: string;
  description: string;
  category: string;
  zone: string;
  lat: number;
  lng: number;
  stops: { name: string; lat: number; lng: number }[];
  price: Price;
  duration: Duration;
  outdoor: boolean;
  time_pref: string;
  hours: Hours | null;
  closed_days: Weekday[];
  only_days: Weekday[];
  preferred_days: Weekday[];
  slots: { days: Weekday[]; start: string }[];
  booking: { required: boolean; note: string | null; hint: string | null } | null;
  flexible_location: boolean;
  travel_note: string | null;
  warnings: string[];
  tags: string[];
  link: string | null;
  image: { wiki: string | null; url?: string | null; gallery?: string[] };
  variants?: Variant[];
  hidden?: Hidden;
  checked: boolean;
  // Agregada desde la app (va al final de la pila de todos).
  custom?: boolean;
};

// from/to: desde y hasta qué hora se puede pasear ese día (si no están, se calcula con "hours").
// no_night: esa noche no hay plan (por ejemplo, porque viajan).
// Con el viaje cargado (data/viaje.json) los días se arman solos, ver schedule.ts:
// limit: a esa hora tienen que estar listos para irse (más tarde que "to" si salen de noche).
// present: quiénes están para el plan del grupo. people: la ventana de cada uno (null si ese día no está).
export type CityDay = {
  date: string;
  weekday: Weekday;
  kind: string;
  hours: number;
  note?: string;
  from?: string;
  to?: string;
  no_night?: boolean;
  limit?: string;
  present?: string[];
  people?: Record<string, { from: string; to: string; night: boolean } | null>;
  sleep?: { lat: number; lng: number; address: string }; // si esa noche duermen en otro alojamiento (se mudan)
};

export type City = {
  id: CityId;
  name: string;
  currency: string;
  base: { label: string; address: string; lat: number; lng: number; note?: string };
  sunrise: string;
  sunset: string;
  days: CityDay[];
  // Quiénes votan en esta ciudad. Si no está, votan todos.
  voters?: string[];
};

export type Trip = {
  name: string;
  members: string[];
  settings: {
    must_limit_per_city: number;
    match_min_likes: number;
    vote_values: Record<VoteValue, number>;
    day_start: string;
    day_end: string;
  };
  cities: City[];
  zones: Record<CityId, Record<string, string>>;
};

// zones vacío: estación de combinación, sirve para calcular cómo llegar pero no se muestra en el mapa.
export type Station = { id: string; name: string; lat: number; lng: number; lines: string[]; zones: string[] };
export type Line = { name: string; color: string; dark?: boolean };
export type Transport = {
  lines: Record<CityId, Record<string, Line>>;
  stations: Record<CityId, Station[]>;
  access: Record<CityId, Record<string, string>>;
};

export type MyVote = { value: VoteValue; variant: string | null };

export type Category = "total" | "match" | "subgrupo" | "capricho" | "descartada";

export type CardResult = {
  card: Card;
  counts: Record<VoteValue, number>;
  likes: number;
  score: number;
  musts: string[];
  likers: string[];
  against?: string[]; // los que votaron "no me interesa": en un plan de subgrupo no se los suma
  noVotes: number;
  variants: { id: string; label: string; count: number; names: string[] }[];
  topVariant: string | null;
  category: Category;
};

export type Results = {
  city: CityId;
  cityName: string;
  currency: string;
  totalVotes: number;
  likePct: number;
  cards: CardResult[];
  matches: CardResult[];
  ranking: CardResult[];
  subgrupos: CardResult[];
  caprichos: CardResult[];
  cementerio: CardResult[];
  numbers: { cost: number; matchMinutes: number; availableHours: number; matches: number };
  affinity: { pairs: { a: string; b: string; sim: number }[]; best: { a: string; b: string; sim: number } | null; worst: { a: string; b: string; sim: number } | null };
  ari: { nonMatches: CardResult[]; sisDescartadas: CardResult[]; claude: { name: string; verdict: string; note: string }[] };
};

export type Decision = { status: DecisionStatus; variant: string | null };
