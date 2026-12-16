# EUROBARADERO: el Tinder del viaje

App web para que los 7 del viaje voten, en secreto y desde el celu, qué hacer en Londres y París. Después, en la tele, se revelan los resultados con una presentación, se decide en "la mesa" qué va de verdad y se mira todo en un mapa.

- **Celu** (`/`): cada uno elige quién es (sin PIN), swipea las cartas de cada ciudad y puede cambiar sus votos en "Mis votos" hasta que se revele.
- **Agregar cartas** (`/agregar/londres`, `/agregar/paris`): si falta algo, cualquiera la suma desde el celu (nombre, qué es, descripción, zona, precio y duración). Aparece al final de la pila de todos y no se guarda quién la agregó. Se puede editar o sacar solo desde el celu que la creó; el admin las saca desde la tele (⚙️ > Cartas agregadas).
- **Tele** (`/tv`): tutorial, lobby con el progreso en vivo (solo cuántas cartas votó cada uno, nunca qué), revelado con clave de admin, presentación, mesa de decisión y mapa.
- **Regla de oro:** antes del revelado ninguna pantalla ni endpoint muestra votos de otros. `/api/results` y `/api/decisions` dan 403 hasta que se revela la ciudad.

## Cómo se vota

| Gesto | Voto | Puntos |
| --- | --- | --- |
| ← izquierda | No me interesa | -1 |
| ↓ abajo | Me da igual | 0 |
| → derecha | Sí | +2 |
| ↑ arriba | Imperdible (máx. 3 por ciudad) | +3 |

Algunas cartas tienen opciones (ver de afuera, entrar, subir...). Al dar Sí o Imperdible aparece "¿Cómo querés hacer X?" y se guarda la opción elegida.

Categorías del resultado: match total (los 7), match (4 o más likes), subgrupo (2 o 3), capricho (1 solo, con imperdible) y cementerio.

## Desarrollo

Requiere Node 24 o más nuevo.

```bash
npm install
# Opcional: sin ADMIN_KEY los botones de admin (revelar, borrar, mesa) no piden clave.
# echo "ADMIN_KEY=una-clave" > .env.local
npm run dev
```

- Celu: http://localhost:3000
- Tele: http://localhost:3000/tv (`/tv?lobby` saltea el tutorial)

La base SQLite se crea sola en `data/db/viaje.sqlite` la primera vez que se abre (o en `DATABASE_PATH`).

### Base con los votos

`data/base-de-votos.sqlite` es una copia de la base real: los votos de Londres y París (ya reveladas) y las cartas que se agregaron desde la app. Para arrancar con esos datos, con el servidor apagado:

```bash
mkdir -p data/db && cp data/base-de-votos.sqlite data/db/viaje.sqlite
```

Al abrirse, la app actualiza las cartas del mazo sin tocar los votos. Si se vuelve a votar, conviene guardar una copia nueva acá.

### Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run fotos` | Busca en Wikipedia/Wikimedia Commons la foto de cada carta y la guarda en `data/fotos.json` (ya viene generado). |
| `npm run seed` | Vuelve a cargar las cartas del mazo en la base. No borra votos. Igual se hace solo cuando cambian `mazo.json` o `fotos.json`. |
| `npm run simular` | Inventa votos de los 7 para probar. Con `-- --revelar` además revela las dos ciudades. No corre con `NODE_ENV=production` (salvo `--forzar`). |
| `npm run traslados` | Compara los traslados que calcula la app con los del planificador oficial de Londres (TfL), ya guardados en el script. |

### Datos

- `data/mazo.json`: viaje, integrantes, ciudades, zonas y cartas (con sus opciones).
- `data/fotos.json`: fotos resueltas por `npm run fotos`. Para forzar una foto puntual, poné `image.file` con el nombre de un archivo de Commons en la carta.
- `data/transporte.json`: estaciones, líneas y "cómo llegar desde el alojamiento" para el mapa, y la red con la que se calculan los traslados. Las que tienen `zones: []` están solo para poder combinar y no se dibujan.
- Las cartas agregadas desde la app viven solo en la base (no en `mazo.json`). En el mapa van al centro de su zona.

### Traslados

No salen de internet: `src/lib/travel.ts` arma el camino con las estaciones y líneas de `data/transporte.json` (caminar a la estación, esperar, viajar, combinar y caminar hasta el lugar) y lo compara con el bus, a pie y en auto. Se va caminando si son hasta 20 minutos o si el transporte casi no ahorra. En Londres le erra unos 3 minutos en promedio contra TfL; las otras ciudades usan los mismos tiempos y no están comparadas.

### Estructura

- `src/app`: páginas (celu, `/tv`) y API (`src/app/api`).
- `src/lib/db.ts`: SQLite (cartas, votos, estado, decisiones).
- `src/lib/results.ts`: el cálculo de resultados.
- `src/lib/itinerary.ts`: la recomendación del itinerario (el plan del grupo, los subgrupos en paralelo y el de cada uno).
- `src/components/map`: el mapa (Leaflet + OpenStreetMap).

## Deploy

Ver [DEPLOY.md](DEPLOY.md). Es un solo contenedor con un volumen para la base.
