"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import { CircleMarker, MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import type { Zone } from "@/lib/geo";
import type { Station } from "@/lib/types";
import { cx } from "@/lib/ui";

type LatLng = [number, number];

// order: el número de parada (en el mapa de un día del itinerario).
export type Pin = { id: string; lat: number; lng: number; emoji: string; ring: string; badge: string | null; faded: boolean; title: string; order?: number };
export type MapZone = Zone & { color: string; dim: boolean };
export type MapStation = Station & { color: string };
export type View = { key: number; bounds: LatLng[]; maxZoom: number };

type Props = {
  base: { lat: number; lng: number };
  pins: Pin[];
  zones: MapZone[];
  stations: MapStation[];
  route: LatLng[] | null;
  selected: string | null;
  view: View;
  tv?: boolean;
  still?: boolean; // no mover el mapa al elegir un lugar (cuando no hay una ficha que lo tape)
  onPin: (id: string) => void;
  onZone: (id: string) => void;
  onBase: () => void;
  onBackground: () => void;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

function pinIcon(p: Pin, selected: boolean, tv?: boolean) {
  const size = (tv ? 46 : 36) * (selected ? 1.3 : 1);
  const html =
    `<div class="${cx("pin", selected && "pin-selected", p.faded && "pin-faded")}" style="--ring:${p.ring};width:${size}px;height:${size}px;font-size:${size * 0.5}px" title="${esc(p.title)}">` +
    `<span>${esc(p.emoji)}</span>${p.badge ? `<i>${esc(p.badge)}</i>` : ""}${p.order ? `<b>${p.order}</b>` : ""}</div>`;
  return L.divIcon({ html, className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

function baseIcon(tv?: boolean) {
  const size = tv ? 58 : 44;
  return L.divIcon({
    html: `<div class="pin pin-base" style="width:${size}px;height:${size}px;font-size:${size * 0.52}px"><span>🏠</span></div>`,
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function Fitter({ view, padding }: { view: View; padding: number }) {
  const map = useMap();
  const first = useRef(true);
  useEffect(() => {
    if (!view.bounds.length) return;
    const bounds = L.latLngBounds(view.bounds);
    const opts = { padding: [padding, padding] as [number, number], maxZoom: view.maxZoom };
    if (first.current) map.fitBounds(bounds, opts);
    else map.flyToBounds(bounds, { ...opts, duration: 0.8 });
    first.current = false;
    // Solo se mueve cuando alguien pide una vista nueva (cambia la key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.key]);
  return null;
}

// En el celu la ficha tapa la mitad de abajo: si el lugar elegido queda debajo, lo sube.
function KeepVisible({ pin, tv }: { pin: Pin | undefined; tv?: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!pin || tv) return;
    const size = map.getSize();
    const pt = map.latLngToContainerPoint([pin.lat, pin.lng]);
    const inside = pt.x > 24 && pt.x < size.x - 24 && pt.y > 40 && pt.y < size.y * 0.38;
    if (!inside) map.panBy(pt.subtract(L.point(size.x / 2, size.y * 0.22)), { duration: 0.4 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin?.id]);
  return null;
}

// Esconde los nombres de estaciones y zonas cuando el mapa está muy alejado, para que no se pisen.
function ZoomClasses({ onBackground }: { onBackground: () => void }) {
  const map = useMapEvents({
    zoomend: () => apply(),
    click: () => onBackground(),
  });
  function apply() {
    const z = map.getZoom();
    map.getContainer().classList.toggle("hide-station-labels", z < 14);
    map.getContainer().classList.toggle("hide-zone-labels", z < 11.5);
  }
  useEffect(apply);
  return null;
}

export function LeafletMap({ base, pins, zones, stations, route, selected, view, tv, still, onPin, onZone, onBase, onBackground }: Props) {
  const icons = useMemo(() => new Map(pins.map((p) => [p.id, pinIcon(p, p.id === selected, tv)])), [pins, selected, tv]);
  const home = useMemo(() => baseIcon(tv), [tv]);

  return (
    <MapContainer
      bounds={view.bounds.length ? L.latLngBounds(view.bounds) : undefined}
      center={view.bounds.length ? undefined : [base.lat, base.lng]}
      zoom={13}
      zoomSnap={0.25}
      zoomDelta={0.5}
      wheelPxPerZoomLevel={120}
      zoomControl={!!tv}
      attributionControl
      className={cx("h-full w-full", tv && "map-tv")}
      style={{ background: "#111" }}
    >
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        className="map-tiles"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      />
      <Fitter view={view} padding={tv ? 60 : 28} />
      <ZoomClasses onBackground={onBackground} />
      {!still && <KeepVisible pin={pins.find((p) => p.id === selected)} tv={tv} />}

      {zones.map(
        (z) =>
          z.shape.length > 2 && (
            <Polygon
              key={z.id}
              positions={z.shape}
              bubblingMouseEvents={false}
              pathOptions={{
                color: z.color,
                weight: tv ? 2.5 : 2,
                dashArray: "6 6",
                fillColor: z.color,
                fillOpacity: z.dim ? 0.03 : 0.1,
                opacity: z.dim ? 0.35 : 0.85,
              }}
              eventHandlers={{ click: () => onZone(z.id) }}
            >
              <Tooltip permanent direction="center" className={cx("zone-label", !z.far && "zone-near", z.dim && "zone-dim", tv && "zone-tv")}>
                {z.short}
              </Tooltip>
            </Polygon>
          ),
      )}

      {stations.map((s) => (
        <CircleMarker
          key={s.id}
          center={[s.lat, s.lng]}
          radius={tv ? 7 : 5}
          bubblingMouseEvents={false}
          pathOptions={{ color: "#0b0910", weight: 2, fillColor: s.color, fillOpacity: 1 }}
        >
          <Tooltip permanent direction="right" offset={[6, 0]} className={cx("station-label", tv && "station-tv")}>
            {s.name}
          </Tooltip>
        </CircleMarker>
      ))}

      {route && route.length > 1 && <Polyline positions={route} pathOptions={{ color: "#ff6b3d", weight: tv ? 5 : 4, dashArray: "2 8", lineCap: "round" }} />}
      {route?.map((p, i) => (
        <CircleMarker key={i} center={p} radius={tv ? 6 : 4} pathOptions={{ color: "#ff6b3d", weight: 2, fillColor: "#fff", fillOpacity: 1 }} />
      ))}

      <Marker position={[base.lat, base.lng]} icon={home} zIndexOffset={2000} eventHandlers={{ click: onBase }} />

      {pins.map((p) => (
        <Marker
          key={p.id}
          position={[p.lat, p.lng]}
          icon={icons.get(p.id)!}
          zIndexOffset={p.id === selected ? 3000 : p.faded ? -500 : 0}
          eventHandlers={{ click: () => onPin(p.id) }}
        />
      ))}
    </MapContainer>
  );
}
