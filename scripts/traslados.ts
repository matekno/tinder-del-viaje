// Compara los traslados que calcula la app (src/lib/travel.ts) con los del planificador oficial de Londres.
// Los minutos reales se consultaron una vez en api.tfl.gov.uk (Journey Planner, día de semana, de puerta a puerta) entre
// lugares públicos. Sirve para ver si un cambio en las velocidades o en data/transporte.json mejora o empeora.
import { rawTravel, routeLabel } from "../src/lib/travel";

type LatLng = [number, number];
const REAL: [from: string, to: string, a: LatLng, b: LatLng, minutes: number][] = [
  ["Queensway", "Abbey Road", [51.5104, -0.1872], [51.532, -0.1775], 31],
  ["Queensway", "Big Ben", [51.5104, -0.1872], [51.5007, -0.1246], 27],
  ["Abbey Road", "Portobello", [51.532, -0.1775], [51.5155, -0.205], 39],
  ["Queensway", "British Museum", [51.5104, -0.1872], [51.5194, -0.127], 30],
  ["Queensway", "Borough Market", [51.5104, -0.1872], [51.5055, -0.091], 36],
  ["Queensway", "Tower Bridge", [51.5104, -0.1872], [51.5055, -0.0754], 43],
  ["Queensway", "Natural History", [51.5104, -0.1872], [51.4967, -0.1764], 23],
  ["Queensway", "Camden Market", [51.5104, -0.1872], [51.5413, -0.1464], 38],
  ["Harrods", "Covent Garden", [51.4994, -0.1632], [51.5117, -0.124], 23],
  ["Buckingham", "Borough Market", [51.5014, -0.1419], [51.5055, -0.091], 33],
  ["Big Ben", "British Museum", [51.5007, -0.1246], [51.5194, -0.127], 30],
  ["Big Ben", "Sky Garden", [51.5007, -0.1246], [51.5112, -0.0835], 22],
  ["Tower Bridge", "Saatchi", [51.5055, -0.0754], [51.4907, -0.159], 36],
  ["London Stadium", "Sky Garden", [51.5386, -0.0164], [51.5112, -0.0835], 42],
  ["Big Ben", "London Stadium", [51.5007, -0.1246], [51.5386, -0.0164], 48],
  ["Camden Market", "British Museum", [51.5413, -0.1464], [51.5194, -0.127], 35],
  ["Natural History", "Big Ben", [51.4967, -0.1764], [51.5007, -0.1246], 27],
  ["Big Ben", "Greenwich", [51.5007, -0.1246], [51.4826, -0.0077], 42],
  ["Portobello", "Harrods", [51.5155, -0.205], [51.4994, -0.1632], 29],
  ["Queensway", "Sky Garden", [51.5104, -0.1872], [51.5112, -0.0835], 35],
];

let off = 0;
let bias = 0;
let worst = 0;
for (const [from, to, a, b, real] of REAL) {
  const t = rawTravel(a, b);
  const ours = t.transit ?? t.walk ?? t.minutes;
  off += Math.abs(ours - real);
  bias += ours - real;
  worst = Math.max(worst, Math.abs(ours - real));
  console.log(`${from} → ${to}`.padEnd(36), `TfL ${real}`.padEnd(8), `app ${ours}`.padEnd(8), routeLabel(t) ?? "a pie");
}
console.log(`\nDiferencia media ${(off / REAL.length).toFixed(1)} min, la peor ${worst}, sesgo ${(bias / REAL.length).toFixed(1)}`);
