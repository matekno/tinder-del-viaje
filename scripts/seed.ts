// Carga (o actualiza) las cartas de data/mazo.json en la base, sin borrar votos.
// La app también lo hace sola al arrancar si el mazo cambió.
import { db, seed } from "../src/lib/db";

const n = seed(db(), true);
console.log(`Listo: ${n} cartas cargadas.`);
