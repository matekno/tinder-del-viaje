# Deploy

Un solo contenedor (Next.js standalone, Node 26) con la base SQLite en un volumen. No necesita servicios externos: las fotos salen de Wikimedia y el mapa de OpenStreetMap, directo desde el navegador.

## Lo que hace falta

| Qué | Valor |
| --- | --- |
| Puerto | `3000` (HTTP) |
| Variable `ADMIN_KEY` | Opcional. Clave para revelar, borrar votos y marcar la mesa. **Sin ella no se pide clave y cualquiera con el link puede usar los botones de admin.** Generar una larga, por ejemplo `openssl rand -base64 24`. En la tele se carga desde ⚙️ > Entrar como admin y queda guardada en ese navegador. |
| Volumen | `/data` (adentro queda `viaje.sqlite`). Sin volumen, los votos se pierden al recrear el contenedor. |
| Health check | `GET /api/progress` responde 200 |

Opcional: `DATABASE_PATH` (por defecto `/data/viaje.sqlite`).

## Build y arranque

```bash
docker build -t tinder-del-viaje .
docker volume create tinder-del-viaje-data
docker run -d --name tinder-del-viaje \
  --restart unless-stopped \
  -p 3000:3000 \
  -e ADMIN_KEY='la-clave' \
  -v tinder-del-viaje-data:/data \
  tinder-del-viaje
```

Con docker compose:

```yaml
services:
  app:
    build: .
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      ADMIN_KEY: ${ADMIN_KEY}
    volumes:
      - data:/data
volumes:
  data:
```

Ponerle adelante el proxy con HTTPS y el subdominio que se elija. No usa WebSockets: la tele consulta cada pocos segundos con fetch común.

## Actualizar

```bash
git pull
docker build -t tinder-del-viaje .
docker rm -f tinder-del-viaje
# y el mismo docker run de arriba
```

Los votos quedan en el volumen, y también lo que cada uno marca en `/papeles` (los links de Drive que pega, las otras cosas que agrega y lo que "no hace falta"): `data/papeles.json` es solo el mapa de la carpeta que se leyó con el conector, y se suma a eso. Si cambió `data/mazo.json`, las cartas se actualizan solas al arrancar: los votos existentes se conservan y las cartas que se sacaron quedan inactivas. Las cartas agregadas desde la app también están en el volumen y no se tocan.

## Backup

La base es un archivo. Con el contenedor andando alcanza con:

```bash
docker exec tinder-del-viaje node -e "require('better-sqlite3')('/data/viaje.sqlite').backup('/data/backup.sqlite').then(()=>console.log('ok'))"
docker cp tinder-del-viaje:/data/backup.sqlite ./viaje-backup.sqlite
```

## Empezar de cero

Desde la tele (`/tv?lobby`, menú ⚙️) se pueden borrar los votos de una ciudad o de todas. Borrar votos no saca las cartas agregadas desde la app: esas se sacan en ⚙️ > Cartas agregadas. También por API:

```bash
curl -X POST https://<dominio>/api/admin/reset -H "x-admin-key: la-clave" -H "Content-Type: application/json" -d '{}'
```
